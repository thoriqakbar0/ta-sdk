# Local Worker tests

`ta-sdk/testing` is an experimental source export in this private workspace. Use Node 26 from the repository root after `npm ci`. It accepts a standard Worker entry point, a directory of ordered SQL migrations, and local bindings. No deployment or cloud credentials are needed.

## Choose a verification target

| Target | Command |
| --- | --- |
| TypeScript and the Effect service contracts | `npm run typecheck` |
| [Feature flags, deterministic scenarios and CLI](examples/flags/README.md) | `node bin/ta.mjs test flags` |
| [Inbox domain and sessions](examples/inbox/README.md) | `node bin/ta.mjs test inbox` |
| [Effect example](examples/effect-contacts/README.md), including Chromium, HTTP, D1 and offline Alchemy binding checks | `npm run test:effect` |
| App created by the skill | `node --test examples/team-inbox/*.test.mjs` with your app directory |
| [Skill generator](skills/ta-sdk/scripts/new-app.mjs), including overwrite protection, app tests, startup and shutdown | `node --test skills/ta-sdk.test.mjs` |
| Six native example apps | `npm test` |
| Harness and sandbox behavior | `npm run test:harness` |
| [Effect CRM evidence](experiments/dx-02/README.md) without executing the submissions | `python3 -B experiments/dx-02/tools/results.py` |

Install Chromium once with `npx playwright install chromium` for browser tests. The generated app tests use temporary local databases. They run independently of the native benchmark catalog.

## Start a Worker

Save the following as a temporary `.mjs` file at the repository root and run it with Node. It exercises the real authentication and contacts endpoints with a synthetic user.

```js
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { request } from '@playwright/test'
import { startSandbox } from 'ta-sdk/testing'

await using sandbox = await startSandbox({
  main: 'benchmarks/native/worker.ts',
  migrations: 'benchmarks/native/migrations',
  bindings: {
    APP: 'crm',
    AUTH_SECRET: randomBytes(32).toString('hex'),
    ORIGIN: '',
  },
})

const client = await request.newContext({
  baseURL: sandbox.origin,
  extraHTTPHeaders: { Origin: sandbox.origin },
})
try {
  const registered = await client.post('/api/auth/sign-up/email', {
    data: { name: 'Seller', email: 'seller@example.test', password: 'local-test-password' },
  })
  assert.equal(registered.ok(), true)
  const response = await client.get('/api/contacts')
  assert.equal(response.status(), 200)
  assert.deepEqual(await response.json(), [])
} finally {
  await client.dispose()
}
```

## Test a change

- Each sandbox listens on a fresh loopback port. It applies `.sql` files in filename order to an empty D1 database bound as `DB`. Use `databaseBinding` for a different name. Access the current database with `await sandbox.database()`.
- `await sandbox.reload()` rebuilds from disk while preserving the origin, cookies and data. Each reload starts from the initial options plus the supplied overrides. Call it after changing Worker code. It does not replay SQL or apply new migrations.
- `await using` disposes of the sandbox even on assertion failure. In Playwright fixtures use `try/finally` and `await sandbox.dispose()` instead.
- For a browser that already signed in, `await sessionPost(page, '/api/auth/organization/invite-member', data)` uses the page's cookies and Origin. Import it from `ta-sdk/testing`. It refuses another origin, prevents redirects and reports common origin-check failures separately from permission denials. Always verify at least one permitted request through the same helper.

## Supply local dependencies

The sandbox returns 503 for unconfigured Worker fetches. Supply Miniflare's `outboundService` to receive outbound requests in a local adapter. A callback can return a Web Response. The sample apps use `SERVICE_URL` and `SERVICE_TOKEN` bindings and send authenticated JSON POST requests. Use a reserved `.test` URL and generate test secrets in memory. Keep provider controls outside the Worker.

For background work, pass Miniflare `queueProducers` and `queueConsumers`. For example, bind `{ JOBS: 'deliveries' }` to a consumer named `deliveries` with `maxBatchSize: 1`, `maxBatchTimeout: 0`, `maxRetries: 2` and `retryDelay: 0`. Use `await sandbox.enqueue('JOBS', message)` to inject a stale delivery.

## Run a standalone example

Each example is a complete HTTP test written by a feature builder without the evaluator's fixtures. Run it directly from the repository root. It creates its own account and disposes of the local runtime.

| Example | What it proves |
| --- | --- |
| [`node benchmarks/examples/billing.mjs`](benchmarks/examples/billing.mjs) | A checkout alone keeps a customer on Free. A correctly signed simulated event unlocks CSV download. |
| [`node benchmarks/examples/ai.mjs`](benchmarks/examples/ai.mjs) | Replaying a completed generation returns the same text after one provider call and one charge. |
| [`node benchmarks/examples/jobs.mjs`](benchmarks/examples/jobs.mjs) | A local queue retries a temporary provider failure using the same delivery key. |

For an agent sending a script over stdin, use `node - < example.mjs`. That command and `node example.mjs` both worked here. Adding `--input-type=module` stalled a sandbox probe during initialization on Node 26.

The helper runs the submitted Worker locally. It is intended for trusted project code, not as a security boundary for arbitrary submissions. It does not run Alchemy, apply cloud migrations, send real email or verify a live provider.
