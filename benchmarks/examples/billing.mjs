import assert from 'node:assert/strict'
import { randomBytes, createHmac } from 'node:crypto'
import { request } from '@playwright/test'
import { startSandbox } from 'ta-sdk/testing'

const webhookSecret = randomBytes(32).toString('hex')
const serviceToken = randomBytes(32).toString('hex')
const checkoutId = randomBytes(16).toString('hex')
let checkouts = 0
console.log('Starting local sandbox')
await using sandbox = await startSandbox({
  main: 'benchmarks/native/worker.ts',
  migrations: 'benchmarks/native/migrations',
  bindings: {
    APP: 'billing',
    AUTH_SECRET: randomBytes(32).toString('hex'),
    ORIGIN: '',
    SERVICE_URL: 'https://billing-provider.test',
    SERVICE_TOKEN: serviceToken,
    PRO_PRICE_ID: 'local-pro-price',
    WEBHOOK_SECRET: webhookSecret,
  },
  outboundService: async (incoming) => {
    assert.equal(new URL(incoming.url).hostname, 'billing-provider.test')
    assert.equal(new URL(incoming.url).pathname, '/checkouts')
    assert.equal(incoming.method, 'POST')
    assert.equal(incoming.headers.get('authorization'), 'Bearer ' + serviceToken)
    const data = await incoming.json()
    assert.equal(typeof data.accountId, 'string')
    assert.equal(data.priceId, 'local-pro-price')
    checkouts++
    return Response.json({ id: checkoutId, url: 'https://billing-provider.test/hosted' })
  },
})
console.log('Sandbox ready')
const client = await request.newContext({
  baseURL: sandbox.origin,
  extraHTTPHeaders: { Origin: sandbox.origin },
})
try {
  const registered = await client.post('/api/auth/sign-up/email', {
    data: { name: 'Customer', email: 'customer@example.test', password: 'local-test-password' },
  })
  assert.equal(registered.ok(), true, 'registration succeeds')
  assert.deepEqual(await (await client.get('/api/subscription')).json(), { plan: 'free' })
  assert.equal((await client.get('/api/report')).status(), 403)
  console.log('PASS registered Free customer: report HTTP 403')
  const checkout = await client.post('/api/checkout')
  assert.equal(checkout.status(), 200)
  assert.equal(typeof (await checkout.json()).url, 'string')
  assert.equal(checkouts, 1)
  assert.deepEqual(await (await client.get('/api/subscription')).json(), { plan: 'free' })
  assert.equal((await client.get('/api/report')).status(), 403)
  console.log('PASS checkout alone: plan Free, report HTTP 403')
  const body = JSON.stringify({
    id: randomBytes(16).toString('hex'),
    checkoutId,
    version: 1,
    status: 'active',
  })
  const signature = createHmac('sha256', webhookSecret).update(body).digest('hex')
  const event = await client.post('/api/billing/webhook', {
    data: body,
    headers: { 'Content-Type': 'application/json', 'x-billing-signature': signature },
  })
  assert.equal(event.status(), 200)
  assert.deepEqual(await (await client.get('/api/subscription')).json(), { plan: 'pro' })
  const report = await client.get('/api/report')
  assert.equal(report.status(), 200)
  assert.match(report.headers()['content-type'], /^text\/csv/)
  assert.ok((await report.text()).trim().length > 0)
  console.log('PASS signed simulated event: plan Pro, nonempty CSV HTTP 200')
  console.log('FIRST_VALID_SMOKE_UTC ' + new Date().toISOString())
} finally {
  await client.dispose()
}
