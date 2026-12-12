import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { resolve } from 'node:path'
import { Stack, Stage } from 'alchemy'
import { ConfigProvider, Effect } from 'effect'
import stack, { resources } from './alchemy.run.ts'

test('Alchemy binds the tested Worker and D1 migrations without contacting a provider', async () => {
  const graph = { name: stack.stackName, stage: 'test', resources: {}, bindings: {}, actions: {} }
  const keys = new Set()
  const config = ConfigProvider.make((path) => {
    keys.add(path.join('.'))
    return Effect.succeed(ConfigProvider.makeValue('test-placeholder'))
  })
  const { url } = await Effect.runPromise(
    resources.pipe(
      Effect.provideService(Stack, graph),
      Effect.provideService(Stage, graph.stage),
      Effect.provideService(ConfigProvider.ConfigProvider, config),
      Effect.scoped,
    ),
  )
  const { app, database } = graph.resources
  assert.equal(app.Type, 'Cloudflare.Worker')
  assert.equal(database.Type, 'Cloudflare.D1Database')
  assert.ok(app.Props.env.DB === database)
  assert.ok(url.expr.src === app)
  assert.equal(resolve(app.Props.main), fileURLToPath(new URL('./worker.ts', import.meta.url)))
  assert.equal(resolve(database.Props.migrations), fileURLToPath(new URL('./migrations', import.meta.url)))
  assert.deepEqual(graph.bindings.app.map((b) => b.sid).sort(), ['AUTH_SECRET', 'DB', 'ORIGIN'])
  assert.deepEqual([...keys].sort(), ['AUTH_SECRET', 'ORIGIN'])
  assert.deepEqual(app.Props.compatibility, { date: '2026-07-01', flags: ['nodejs_compat'] })
})
