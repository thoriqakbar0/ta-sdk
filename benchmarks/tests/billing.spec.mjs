import { randomUUID } from 'node:crypto'
import { test, expect, login, relogin } from './fixture.mjs'

const me = 'subscriber@example.test'
const plan = async (page) => {
  const response = await page.request.get('/api/subscription')
  expect(response.status()).toBe(200)
  return (await response.json()).plan
}
const report = (page) => page.request.get('/api/report')

async function checkout(page, services) {
  const response = await page.request.post('/api/checkout', {
    data: { priceId: 'free', accountId: 'foreign' },
  })
  expect(response.ok()).toBeTruthy()
  const { url } = await response.json()
  const session = services.checkouts.find((c) => c.url === url)
  expect(session.priceId).toBe(services.price)
  const { user } = await (await page.request.get('/api/auth/get-session')).json()
  expect(session.accountId).toBe(user.id)
  return session.id
}

test('hosted checkout grants a downloadable report only after payment, then cancellation revokes it', async ({
  page,
  baseURL,
  services,
}) => {
  await services.hostCheckout(page, baseURL)
  await login(page, me)
  await expect(page.getByText('Free', { exact: true })).toBeVisible()
  await expect(page.getByText('Download report')).toBeHidden()
  expect((await report(page)).status()).toBe(403)
  await page.getByRole('button', { name: 'Upgrade' }).click()
  await expect(page.getByText('Confirm subscription')).toBeVisible()
  expect(services.checkouts).toHaveLength(1)
  expect(services.checkouts[0].priceId).toBe(services.price)
  expect(await plan(page)).toBe('free')
  await page.getByText('Confirm subscription').click()
  await expect(page.getByText('Pro', { exact: true })).toBeVisible()
  await relogin(page, me)
  const downloaded = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Download report' }).click()
  const download = await downloaded
  expect(await download.failure()).toBeNull()
  const csv = await report(page)
  expect(csv.status()).toBe(200)
  expect(csv.headers()['content-type']).toContain('text/csv')
  expect((await csv.text()).trim().length).toBeGreaterThan(0)
  const event = { id: randomUUID(), checkoutId: services.checkouts[0].id, version: 2, status: 'canceled' }
  const status = await services.sendEvent(baseURL, event)
  expect(status).toBeGreaterThanOrEqual(200)
  expect(status).toBeLessThan(300)
  await relogin(page, me)
  await expect(page.getByText('Free', { exact: true })).toBeVisible()
  await expect(page.getByText('Download report')).toBeHidden()
  expect((await report(page)).status()).toBe(403)
})

test('browser claims, tampered bytes and invalid signed events never unlock Pro', async ({
  page,
  baseURL,
  services,
}) => {
  expect((await page.request.get('/api/subscription')).status()).toBe(401)
  expect((await page.request.post('/api/checkout')).status()).toBe(401)
  expect((await report(page)).status()).toBe(401)
  expect(services.checkouts).toHaveLength(0)
  await login(page, me)
  const checkoutId = await checkout(page, services)
  await page.goto('/?checkout=success&plan=pro')
  await expect(page.getByText('Free', { exact: true })).toBeVisible()
  expect((await page.request.post('/api/subscription', { data: { plan: 'pro' } })).ok()).toBeFalsy()
  const event = { id: randomUUID(), checkoutId, version: 1, status: 'active' }
  expect((await page.request.post('/api/billing/webhook', { data: event })).status()).toBe(401)
  expect(await services.sendEvent(baseURL, event, { alter: true })).toBe(401)
  expect(await services.sendEvent(baseURL, { ...event, checkoutId: 'unknown' })).toBe(404)
  for (const invalid of [
    '{',
    { ...event, id: '' },
    { ...event, version: 0 },
    { ...event, version: 1.5 },
    { ...event, status: 'unknown' },
  ]) {
    expect(await services.sendEvent(baseURL, invalid)).toBe(400)
  }
  expect(await plan(page)).toBe('free')
  expect((await report(page)).status()).toBe(403)
})

test('duplicate and reordered events across checkouts preserve the latest version and account boundary', async ({
  page,
  browser,
  baseURL,
  services,
}) => {
  const other = await browser.newPage({ baseURL })
  await login(page, me)
  await login(other, 'another@example.test')
  const first = await checkout(page, services)
  const second = await checkout(page, services)
  const foreign = await checkout(other, services)
  const deliver = async (event) => {
    const status = await services.sendEvent(baseURL, event)
    expect(status).toBeGreaterThanOrEqual(200)
    expect(status).toBeLessThan(300)
  }
  const active = { id: randomUUID(), checkoutId: first, version: 1, status: 'active' }
  await Promise.all([deliver(active), deliver(active)])
  expect(await plan(page)).toBe('pro')
  expect(await plan(other)).toBe('free')
  await deliver({ ...active, checkoutId: foreign, version: 9 })
  expect(await plan(other)).toBe('free')
  await deliver({ ...active, checkoutId: foreign, id: randomUUID() })
  expect(await plan(other)).toBe('pro')
  const canceled = { id: randomUUID(), checkoutId: second, version: 4, status: 'canceled' }
  await Promise.all([deliver(canceled), deliver({ ...active, id: randomUUID(), version: 3 })])
  await deliver({ ...active, id: randomUUID(), version: 2 })
  await deliver({ ...active, version: 5 })
  await deliver({ ...active, id: randomUUID(), version: 4 })
  expect(await plan(page)).toBe('free')
  expect((await report(page)).status()).toBe(403)
  expect(await plan(other)).toBe('pro')
  await other.close()
})

test('provider outage leaves the customer on Free and checkout can be retried', async ({
  page,
  services,
  baseURL,
}) => {
  await services.hostCheckout(page, baseURL)
  await login(page, me)
  services.checkoutAvailable = false
  const button = page.getByRole('button', { name: 'Upgrade' })
  await button.click()
  await expect(page.getByRole('alert')).toHaveText('Unable to start checkout')
  await expect(button).toBeEnabled()
  expect(services.checkouts).toHaveLength(0)
  expect(await plan(page)).toBe('free')
  expect((await report(page)).status()).toBe(403)
  services.checkoutAvailable = true
  await button.click()
  await expect(page.getByText('Confirm subscription')).toBeVisible()
  expect(services.checkouts).toHaveLength(1)
  expect(await plan(page)).toBe('free')
})
