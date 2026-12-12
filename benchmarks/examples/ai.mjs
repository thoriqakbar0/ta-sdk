import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { request } from '@playwright/test'
import { Response as LocalResponse } from 'miniflare'
import { startSandbox } from 'ta-sdk/testing'

let calls = 0
const serviceToken = randomBytes(32).toString('hex')
console.log('Starting local Worker sandbox')
await using sandbox = await startSandbox({
  main: 'benchmarks/native/worker.ts',
  migrations: 'benchmarks/native/migrations',
  bindings: {
    APP: 'ai',
    AUTH_SECRET: randomBytes(32).toString('hex'),
    ORIGIN: '',
    SERVICE_URL: 'https://provider.test',
    SERVICE_TOKEN: serviceToken,
  },
  outboundService: async (req) => {
    assert.equal(new URL(req.url).pathname, '/generate')
    assert.equal(req.method, 'POST')
    assert.equal(req.headers.get('Authorization'), 'Bearer ' + serviceToken)
    assert.ok(req.headers.get('Idempotency-Key'))
    assert.deepEqual(await req.json(), { prompt: 'Write a friendly greeting' })
    calls++
    return new LocalResponse('Hello from the local writing stub.', {
      headers: { 'Content-Type': 'text/plain; charset=utf-8' },
    })
  },
})
console.log('Local Worker ready')
const client = await request.newContext({
  baseURL: sandbox.origin,
  extraHTTPHeaders: { Origin: sandbox.origin },
})
try {
  const registration = await client.post('/api/auth/sign-up/email', {
    data: { name: 'Local writer', email: 'writer@example.test', password: 'local-writing-password' },
  })
  assert.equal(registration.status(), 200)
  console.log('PASS: registration over Worker HTTP')
  const usage = async () => {
    const res = await client.get('/api/usage')
    assert.equal(res.status(), 200)
    return res.json()
  }
  assert.deepEqual(await usage(), { used: 0, reserved: 0, limit: 2 })
  const data = { requestId: 'local-replay', prompt: 'Write a friendly greeting' }
  const first = await client.post('/api/generate', { data })
  assert.equal(first.status(), 200)
  assert.match(first.headers()['content-type'], /^text\/plain/)
  const original = await first.text()
  assert.equal(original, 'Hello from the local writing stub.')
  assert.deepEqual(await usage(), { used: 1, reserved: 0, limit: 2 })
  const replay = await client.post('/api/generate', { data })
  assert.equal(replay.status(), 200)
  assert.equal(await replay.text(), original)
  assert.deepEqual(await usage(), { used: 1, reserved: 0, limit: 2 })
  assert.equal(calls, 1)
  console.log('PASS: generation and replay over Worker HTTP; one provider call; usage 1, reserved 0, limit 2')
  console.log('FIRST_VALID_SMOKE_UTC=' + new Date().toISOString())
} finally {
  await client.dispose()
}
