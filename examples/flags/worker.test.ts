import assert from 'node:assert/strict'
import { test } from 'node:test'
import { startSandbox } from 'ta-sdk/testing'
import { defineFlags } from 'ta-sdk/flags'
import config from './flags.json' with { type: 'json' }

test('Worker uses Better Auth identity and sends only decisions to the browser', async () => {
  await using app = await startSandbox({
    main: 'examples/flags/worker.ts',
    migrations: 'examples/effect-contacts/migrations',
    bindings: { AUTH_SECRET: crypto.randomUUID(), ORIGIN: '' },
  })
  const url = app.origin + '/api/features'
  assert.equal((await fetch(url)).status, 401)
  const signup = await fetch(app.origin + '/api/auth/sign-up/email', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: app.origin },
    body: JSON.stringify({ name: 'Sam', email: 'sam@example.test', password: crypto.randomUUID() }),
  })
  assert.equal(signup.status, 200)
  const cookie = signup.headers.getSetCookie().map(c => c.split(';')[0]).join('; ')
  const { user } = await signup.json() as { user: { id: string } }
  const expected = defineFlags(config).enabled('new-inbox', { workspaceId: user.id })
  const forged = expected ? 'legacy' : 'acme'
  const response = await fetch(url + '?workspaceId=' + forged, { headers: { cookie, 'X-Workspace': forged } })
  assert.equal(response.status, 200)
  assert.deepEqual(await response.json(), { newInbox: expected, quickSearch: false })
})
