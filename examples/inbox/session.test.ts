import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { test } from 'node:test'
import * as InMemory from '@alchemy.run/domain/InMemory'
import { betterAuth } from 'better-auth'
import { Effect, Layer, Result } from 'effect'
import { Session } from 'ta-sdk'
import { Inbox, Members } from './app.ts'
import { SyncSubscription } from './billing.ts'
import { Welcome, welcome } from './jobs/welcome.ts'
import { OpenWorkspace, Workspace } from './workspace.ts'

test('a Better Auth session is scoped to its workspace, including concurrent requests', async (t) => {
  const database = new DatabaseSync(':memory:')
  t.after(() => database.close())
  database.exec(readFileSync(new URL('../effect-contacts/migrations/0000_auth.sql', import.meta.url), 'utf8'))
  const baseURL = 'https://inbox.test'
  const auth = betterAuth({
    database, baseURL, secret: crypto.randomUUID(),
    emailAndPassword: { enabled: true }, telemetry: { enabled: false },
  })
  async function register(name: string) {
    const response = await auth.handler(new Request(baseURL + '/api/auth/sign-up/email', {
      method: 'POST',
      headers: { origin: baseURL, 'content-type': 'application/json' },
      body: JSON.stringify({ name, email: name + '@inbox.test', password: crypto.randomUUID() }),
    }))
    assert.equal(response.status, 200)
    const cookie = response.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ')
    const session = await auth.api.getSession({ headers: new Headers({ cookie }) })
    assert.ok(session)
    return { id: session.user.id, headers: { cookie } }
  }
  const aya = await register('aya')
  const bea = await register('bea')
  const chen = await register('chen')
  const dan = await register('dan')
  const deliveries: string[] = []
  const send = Welcome.toLayer(Effect.succeed({
    send: ({ deliveryId }) => Effect.sync(() => {
      deliveries.push(deliveryId)
      return {}
    }),
  }))
  const host = InMemory.make({ manual: true })
  const model = Inbox.layer(welcome).pipe(Layer.provide(Layer.merge(host.layer, send)))
  const session = Session.from((headers) => auth.api.getSession({ headers }))
  await Effect.runPromise(Effect.gen(function* () {
    const workspaces = yield* Workspace
    const api = yield* Members.clientInProcess
    const workspaceId = 'design'
    yield* workspaces.send(new OpenWorkspace({ workspaceId, ownerId: aya.id }))
    yield* workspaces.send(new OpenWorkspace({ workspaceId: 'sales', ownerId: bea.id }))
    yield* workspaces.send(new SyncSubscription({ workspaceId, plan: 'team', version: 1 }))

    const input = { workspaceId, userId: bea.id }
    const anonymous = yield* api.AddMember(input).pipe(Effect.flip)
    assert.equal(anonymous._tag, 'SignedOut')
    const outsider = yield* api.AddMember(input, { headers: bea.headers }).pipe(Effect.flip)
    assert.equal(outsider._tag, 'AccessDenied')
    const other = yield* api.AddMember({ ...input, workspaceId: 'sales', userId: dan.id },
      { headers: bea.headers }).pipe(Effect.flip)
    assert.equal(other._tag, 'SeatsFull')
    yield* api.AddMember(input, { headers: aya.headers })

    const results = yield* Effect.all([
      Effect.result(api.AddMember({ workspaceId, userId: chen.id }, { headers: bea.headers })),
      Effect.result(api.AddMember({ workspaceId, userId: dan.id }, { headers: aya.headers })),
    ], { concurrency: 'unbounded' })
    assert.deepEqual(results.map((r) => Result.isFailure(r) ? r.failure._tag : 'added').sort(), ['SeatsFull', 'added'])
    yield* host.control.drain
    assert.deepEqual(host.control.failures, [])
    assert.ok(yield* host.control.idle)
  }).pipe(Effect.scoped, Effect.provide(Layer.merge(session, model))))
  assert.deepEqual(deliveries, ['Workspace/design:3', 'Workspace/design:4'])
})
