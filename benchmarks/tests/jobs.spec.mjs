import { test, expect, login, relogin } from './fixture.mjs'

const me = 'reports@example.test'
const title = 'March renewals'
const create = (page, requestId, extra) =>
  page.request.post('/api/jobs', { data: { requestId, title, ...extra } })
const retry = (page, id) => page.request.post('/api/jobs/' + id + '/retry')
async function jobs(page) {
  const result = await page.request.get('/api/jobs')
  expect(result.status()).toBe(200)
  return result.json()
}
async function completed(page, id, status = 'completed') {
  await expect
    .poll(async () => (await jobs(page)).find((row) => row.id === id)?.status, { timeout: 10_000 })
    .toBe(status)
  return (await jobs(page)).find((row) => row.id === id)
}
async function submit(page) {
  await page.getByLabel('Report title').fill(title)
  await page.getByRole('button', { name: 'Queue report' }).click()
}

test('a transient error and a lost acknowledgement cause three attempts but one delivery', async ({
  page,
  services,
  sandbox,
}) => {
  await login(page, me)
  const gate = Promise.withResolvers()
  services.deliver = async () => {
    await gate.promise
    return ['reject', 'lost', 'accept'][services.deliveries.length - 1]
  }
  const row = page.getByRole('listitem').filter({ hasText: title })
  try {
    await submit(page)
    await expect(row).toContainText('Queued')
    await expect.poll(() => services.deliveries.length).toBe(1)
    expect(services.accepted.size).toBe(0)
  } finally {
    gate.resolve()
  }
  await expect(row).toContainText('Completed', { timeout: 10_000 })
  await expect(row).toContainText('3')
  const [job] = await jobs(page)
  expect(job.attempts).toBe(3)
  expect(services.deliveries).toEqual(Array(3).fill({ id: job.id, title, key: job.id }))
  expect([...services.accepted.values()]).toEqual([{ id: job.id, title }])
  await sandbox.redeliver({ id: job.id, generation: 1 })
  await relogin(page, me)
  await expect(row).toContainText('Completed')
  expect(services.deliveries).toHaveLength(3)
  expect((await retry(page, job.id)).status()).toBe(409)
})

test('manual retry restarts an exhausted report after login and keeps its delivery key', async ({
  page,
  services,
}) => {
  await login(page, me)
  services.deliver = () => 'reject'
  await submit(page)
  const row = page.getByRole('listitem').filter({ hasText: title })
  await expect(row).toContainText('Failed', { timeout: 10_000 })
  const [job] = await jobs(page)
  expect(job).toMatchObject({ status: 'failed', attempts: 3 })
  expect(services.accepted.size).toBe(0)
  await relogin(page, me)
  services.deliver = () => 'accept'
  await row.getByRole('button', { name: 'Retry' }).click()
  await expect(row).toContainText('Completed')
  await expect(row.getByText('Retry')).toBeHidden()
  expect(await jobs(page)).toEqual([{ ...job, status: 'completed', attempts: 1 }])
  expect(services.deliveries.map((d) => d.key)).toEqual(Array(4).fill(job.id))
  expect(services.accepted.size).toBe(1)
})

test('concurrent creates and retries are idempotent, isolated and ignore stale generations', async ({
  page,
  browser,
  baseURL,
  services,
  sandbox,
}) => {
  const other = await browser.newPage({ baseURL })
  expect((await page.request.get('/api/jobs')).status()).toBe(401)
  expect((await create(page, 'first')).status()).toBe(401)
  expect((await retry(page, 'unknown')).status()).toBe(401)
  await login(page, me)
  await login(other, 'other@example.test')
  expect((await create(page, '')).status()).toBe(400)
  expect((await create(page, 'empty', { title: ' ' })).status()).toBe(400)
  services.deliver = () => 'reject'
  const responses = await Promise.all([create(page, 'first'), create(page, 'first', { userId: 'foreign' })])
  expect(responses.map((r) => r.status())).toEqual([202, 202])
  const { id } = await responses[0].json()
  expect((await responses[1].json()).id).toBe(id)
  expect((await create(page, 'first', { title: 'Other title' })).status()).toBe(409)
  expect((await completed(page, id, 'failed')).attempts).toBe(3)
  expect(await jobs(other)).toEqual([])
  expect([403, 404]).toContain((await retry(other, id)).status())
  expect(services.deliveries).toHaveLength(3)

  const gate = Promise.withResolvers()
  services.deliver = async () => {
    await gate.promise
    return 'accept'
  }
  try {
    const retried = await Promise.all([retry(page, id), retry(page, id)])
    expect(retried.map((r) => r.status()).sort()).toEqual([202, 409])
    await expect.poll(() => services.deliveries.length).toBe(4)
    await sandbox.redeliver({ id, generation: 1 })
  } finally {
    gate.resolve()
  }
  expect((await completed(page, id)).attempts).toBe(1)
  const next = await create(other, 'first')
  expect(next.status()).toBe(202)
  const secondId = (await next.json()).id
  expect(secondId).not.toBe(id)
  await completed(other, secondId)
  expect(await jobs(page)).toEqual([{ id, title, status: 'completed', attempts: 1 }])
  expect(services.deliveries.map((d) => d.id)).toEqual([id, id, id, id, secondId])
  expect(services.accepted.size).toBe(2)
  await other.close()
})

test('a missing queue binding leaves a recoverable failed job instead of a stuck one', async ({
  page,
  sandbox,
  services,
}) => {
  await sandbox.redeploy({ queue: false })
  await login(page, me)
  const result = await create(page, 'no-queue')
  expect(result.status()).toBe(503)
  const { id } = await result.json()
  expect(id).toBeTruthy()
  expect(await jobs(page)).toEqual([{ id, title, status: 'failed', attempts: 0 }])
  expect(services.deliveries).toHaveLength(0)
  await sandbox.redeploy()
  expect((await retry(page, id)).status()).toBe(202)
  expect((await completed(page, id)).attempts).toBe(1)
  expect(services.accepted.size).toBe(1)
})
