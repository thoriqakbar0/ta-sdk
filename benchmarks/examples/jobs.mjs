import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { request } from '@playwright/test'
import { Response as LocalResponse } from 'miniflare'
import { startSandbox } from 'ta-sdk/testing'

let deliveries = 0
let accepted = 0
let deliveryKey
let sandbox
let client
try {
  sandbox = await startSandbox({
    main: 'benchmarks/native/worker.ts',
    migrations: 'benchmarks/native/migrations',
    bindings: {
      APP: 'jobs',
      AUTH_SECRET: randomBytes(32).toString('hex'),
      ORIGIN: '',
      SERVICE_URL: 'https://delivery.test',
      SERVICE_TOKEN: randomBytes(32).toString('hex'),
    },
    queueProducers: { JOBS: 'deliveries' },
    queueConsumers: { deliveries: { maxBatchSize: 1, maxBatchTimeout: 0, maxRetries: 2, retryDelay: 0 } },
    outboundService: async (req) => {
      assert.equal(new URL(req.url).pathname, '/deliver')
      const body = await req.json()
      assert.equal(body.title, 'Transient smoke report')
      assert.equal(req.headers.get('Idempotency-Key'), body.id)
      if (deliveryKey) assert.equal(req.headers.get('Idempotency-Key'), deliveryKey)
      deliveryKey = req.headers.get('Idempotency-Key')
      deliveries++
      if (deliveries === 1) return new LocalResponse('Temporary local failure', { status: 503 })
      accepted++
      return new LocalResponse('Accepted', { status: 200 })
    },
  })
  client = await request.newContext({ baseURL: sandbox.origin, extraHTTPHeaders: { Origin: sandbox.origin } })
  const registration = await client.post('/api/auth/sign-up/email', {
    data: { name: 'Local customer', email: 'local-smoke@example.test', password: 'local-smoke-password' },
  })
  assert.equal(registration.status(), 200)
  const queued = await client.post('/api/jobs', {
    data: { requestId: 'local-transient-smoke', title: 'Transient smoke report' },
  })
  assert.equal(queued.status(), 202)
  const { id } = await queued.json()
  const deadline = Date.now() + 20000
  let job
  while (Date.now() < deadline) {
    const response = await client.get('/api/jobs')
    assert.equal(response.status(), 200)
    job = (await response.json()).find((row) => row.id === id)
    if (job?.status === 'completed') break
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
  assert.equal(job?.status, 'completed')
  assert.equal(job.attempts, 2)
  assert.equal(deliveries, 2)
  assert.equal(accepted, 1)
  console.log(
    JSON.stringify({
      result: 'PASS',
      utc: new Date().toISOString(),
      httpCreate: 202,
      httpList: 200,
      status: job.status,
      attempts: job.attempts,
      deliveryCalls: deliveries,
      local503s: 1,
      acceptedEffects: accepted,
      sameIdempotencyKey: true,
      queue: 'actual local queue',
    }),
  )
} finally {
  await client?.dispose()
  await sandbox?.dispose()
}
