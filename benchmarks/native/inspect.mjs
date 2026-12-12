import { Stack, Stage } from 'alchemy'
import * as ConfigProvider from 'effect/ConfigProvider'
import * as Effect from 'effect/Effect'
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { apps, compatibilityDate, queueRetries, usesService } from '../catalog.ts'
import stack, { resources } from './alchemy.run.ts'

// Run Alchemy's declarations without building the provider or state layers.
// Resolve only synthetic values. Return names and edges, never env contents.
export async function inspectResources() {
  const graph = { name: stack.stackName, stage: 'test', resources: {}, bindings: {}, actions: {} }
  const keys = new Set()
  const config = ConfigProvider.make((path) => {
    keys.add(path.join('.'))
    return Effect.succeed(ConfigProvider.makeValue('test-placeholder'))
  })
  const urls = await Effect.runPromise(
    resources.pipe(
      Effect.provideService(Stack, graph),
      Effect.provideService(Stage, graph.stage),
      Effect.provideService(ConfigProvider.ConfigProvider, config),
      Effect.scoped,
    ),
  )
  const { Deliveries: queue, DeliverReports: consumer } = graph.resources
  if (
    queue?.Type !== 'Cloudflare.Queues.Queue' ||
    consumer?.Type !== 'Cloudflare.Queues.Consumer' ||
    consumer.Props.queueId.expr.src !== queue ||
    consumer.Props.queueId.identifier !== 'queueId' ||
    consumer.Props.scriptName.expr.src !== graph.resources.jobs ||
    consumer.Props.scriptName.identifier !== 'workerName' ||
    consumer.Props.settings.batchSize !== 1 ||
    consumer.Props.settings.maxRetries !== queueRetries
  )
    throw new Error('The jobs queue and its consumer do not match the local runner')

  const workers = {}
  for (const app of apps) {
    const worker = graph.resources[app]
    const db = graph.resources[app + '-db']
    const bindings = graph.bindings[app]?.map((binding) => binding.sid).sort() ?? []
    const expected = [
      'APP',
      'DB',
      'AUTH_SECRET',
      'ORIGIN',
      ...(usesService(app) ? ['SERVICE_URL', 'SERVICE_TOKEN'] : []),
      ...(app === 'billing' ? ['WEBHOOK_SECRET', 'PRO_PRICE_ID'] : []),
      ...(app === 'jobs' ? ['JOBS'] : []),
    ]
    if (
      worker?.Type !== 'Cloudflare.Worker' ||
      db?.Type !== 'Cloudflare.D1Database' ||
      worker.Props.env.DB !== db ||
      worker.Props.env.APP !== app ||
      (app === 'jobs' && worker.Props.env.JOBS !== queue) ||
      worker.Props.compatibility.date !== compatibilityDate ||
      urls[app]?.expr.src !== worker ||
      resolve(worker.Props.main) !== resolve('benchmarks/native/worker.ts') ||
      resolve(db.Props.migrations) !== resolve('benchmarks/native/migrations') ||
      !existsSync(worker.Props.main) ||
      !existsSync(db.Props.migrations) ||
      bindings.length !== expected.length ||
      expected.some((name) => !bindings.includes(name))
    )
      throw new Error('Invalid Worker, database or bindings for ' + app)

    workers[app] = {
      worker: worker.LogicalId,
      main: worker.Props.main,
      database: db.LogicalId,
      migrations: db.Props.migrations,
      bindings,
      config: [...keys].filter((key) => key.startsWith(app.toUpperCase() + '_')).sort(),
      ...(app === 'jobs'
        ? {
            queue: queue.LogicalId,
            consumer: consumer.LogicalId,
            maxRetries: consumer.Props.settings.maxRetries,
          }
        : {}),
    }
  }
  return workers
}
