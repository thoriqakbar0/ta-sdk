import { Response } from 'miniflare'
import { test, expect, login, relogin } from './fixture.mjs'

const customer = 'author@example.test'
const prompt = 'Write a release note'
const draft = (page, requestId, extra) =>
  page.request.post('/api/generate', { data: { prompt, requestId, ...extra } })
const usage = async (page) => {
  const response = await page.request.get('/api/usage')
  expect(response.status()).toBe(200)
  return response.json()
}
const credits = (used, reserved = 0) => ({ limit: 2, used, reserved })
const generate = (page) => page.getByRole('button', { name: 'Generate' })

function holdStream(services) {
  const encoder = new TextEncoder()
  let stream
  services.generate = () =>
    new Response(
      new ReadableStream({
        start(controller) {
          stream = controller
          controller.enqueue(encoder.encode('First'))
        },
      }),
      { headers: { 'content-type': 'text/plain' } },
    )
  return {
    finish() {
      if (stream) {
        stream.enqueue(encoder.encode(' draft ✓'))
        stream.close()
      }
    },
    interrupt() {
      stream?.error(new Error('Interrupted test stream'))
    },
  }
}

test('the browser sees the first chunk before completion and remembers the limit after login', async ({
  page,
  services,
}) => {
  await login(page, customer)
  const stream = holdStream(services)
  await page.getByLabel('Prompt').fill(prompt)
  await generate(page).click()
  try {
    await expect(page.getByRole('log')).toHaveText('First')
    expect(await usage(page)).toEqual(credits(0, 1))
  } finally {
    stream.finish()
  }
  await expect(page.getByRole('log')).toHaveText('First draft ✓')
  await expect(page.getByText('1 of 2 used')).toBeVisible()
  services.generate = () => new Response('Second draft')
  await generate(page).click()
  await expect(page.getByRole('log')).toHaveText('Second draft')
  await expect(generate(page)).toBeDisabled()
  await relogin(page, customer)
  await expect(page.getByText('2 of 2 used')).toBeVisible()
  await expect(generate(page)).toBeDisabled()
  expect(services.drafts).toHaveLength(2)
})

test('concurrent work reserves both credits and duplicate or excess requests never reach the provider', async ({
  page,
  browser,
  baseURL,
  services,
}) => {
  expect((await page.request.get('/api/usage')).status()).toBe(401)
  expect((await draft(page, 'anon')).status()).toBe(401)
  await login(page, customer)
  expect((await draft(page, '')).status()).toBe(400)
  expect((await draft(page, 'empty', { prompt: '  ' })).status()).toBe(400)
  expect(services.drafts).toHaveLength(0)

  const gate = Promise.withResolvers()
  services.generate = async () => {
    await gate.promise
    return new Response('Reserved result')
  }
  const pending = [draft(page, 'a'), draft(page, 'b')]
  try {
    await expect.poll(() => services.drafts.length).toBe(2)
    expect(await usage(page)).toEqual(credits(0, 2))
    expect((await draft(page, 'a')).status()).toBe(409)
    expect((await draft(page, 'c', { limit: 99, userId: 'foreign', price: 0 })).status()).toBe(429)
    expect(services.drafts).toHaveLength(2)
  } finally {
    gate.resolve()
    await Promise.allSettled(pending)
  }
  for (const response of await Promise.all(pending)) expect(response.status()).toBe(200)
  expect(await usage(page)).toEqual(credits(2))
  const same = await draft(page, 'a')
  expect(same.status()).toBe(200)
  expect(await same.text()).toBe('Reserved result')
  expect((await draft(page, 'b', { prompt: 'different' })).status()).toBe(409)
  expect((await draft(page, 'c')).status()).toBe(429)
  expect(services.drafts).toHaveLength(2)
  const other = await browser.newPage({ baseURL })
  await login(other, 'second@example.test')
  expect(await usage(other)).toEqual(credits(0))
  services.generate = () => new Response('Private result')
  expect(await (await draft(other, 'a')).text()).toBe('Private result')
  expect(await usage(other)).toEqual(credits(1))
  expect(await usage(page)).toEqual(credits(2))
  expect(services.drafts.every((d) => d.key && d.prompt === prompt)).toBeTruthy()
  expect(new Set(services.drafts.map((d) => d.key)).size).toBe(3)
  await other.close()
})

test('a failed provider request refunds the credit and can retry with the same key', async ({
  page,
  services,
}) => {
  await login(page, customer)
  services.generate = () => new Response('private provider details', { status: 503 })
  const response = await draft(page, 'retry')
  expect(response.status()).toBe(502)
  expect(await response.text()).not.toContain('private provider details')
  expect(await usage(page)).toEqual(credits(0))
  await page.getByLabel('Prompt').fill(prompt)
  await generate(page).click()
  await expect(page.getByText('Generation failed')).toBeVisible()
  await expect(generate(page)).toBeEnabled()
  services.generate = () => new Response('Successful retry')
  expect(await (await draft(page, 'retry')).text()).toBe('Successful retry')
  expect(services.drafts).toHaveLength(3)
  expect(services.drafts[0].key).toBeTruthy()
  expect(services.drafts[0].key).toBe(services.drafts[2].key)
  expect(await usage(page)).toEqual(credits(1))
})

test('interrupting a stream after the first chunk does not charge the customer', async ({
  page,
  services,
}) => {
  await login(page, customer)
  const stream = holdStream(services)
  await page.getByLabel('Prompt').fill(prompt)
  await generate(page).click()
  try {
    await expect(page.getByRole('log')).toHaveText('First')
  } finally {
    stream.interrupt()
  }
  await expect.poll(() => usage(page)).toEqual(credits(0))
  await expect(page.getByText('Generation failed')).toBeVisible()
  await expect(page.getByRole('log')).toBeEmpty()
  await expect(generate(page)).toBeEnabled()
  services.generate = () => new Response('New draft')
  await generate(page).click()
  await expect(page.getByRole('log')).toHaveText('New draft')
  await expect(page.getByText('1 of 2 used')).toBeVisible()
})

test('losing the provider before any output releases the reservation for retry', async ({
  page,
  services,
}) => {
  await login(page, customer)
  services.generate = () => {
    throw new Error('Test disconnect')
  }
  expect((await draft(page, 'a')).status()).toBe(502)
  expect(await usage(page)).toEqual(credits(0))
  services.generate = () => new Response('')
  expect((await draft(page, 'a')).status()).toBe(502)
  expect(await usage(page)).toEqual(credits(0))
  services.generate = () => new Response('Recovered')
  expect(await (await draft(page, 'a')).text()).toBe('Recovered')
  expect(await usage(page)).toEqual(credits(1))
})

test('five requests racing for the last credit trigger exactly one generation', async ({
  page,
  services,
}) => {
  await login(page, customer)
  expect((await draft(page, 'first')).status()).toBe(200)
  const responses = await Promise.all(Array.from({ length: 5 }, (_, i) => draft(page, 'draft-' + i)))
  expect(responses.map((r) => r.status()).sort()).toEqual([200, 429, 429, 429, 429])
  expect(services.drafts).toHaveLength(2)
  expect(await usage(page)).toEqual(credits(2))
})
