import * as Alchemy from 'alchemy'
import * as Cloudflare from '@alchemy.run/cloudflare'
import * as Config from 'effect/Config'
import * as Effect from 'effect/Effect'
import { apps, compatibilityDate, queueRetries, usesService } from '../catalog.ts'

// Run the same resource declarations with an in-memory Stack for offline inspection.
export const resources = Effect.gen(function* () {
  const urls: Record<string, unknown> = {}
  for (const app of apps) {
    const prefix = app.toUpperCase()
    const DB = yield* Cloudflare.D1.Database(app + '-db', {
      migrations: './benchmarks/native/migrations',
    })
    const queue = app === 'jobs' ? yield* Cloudflare.Queues.Queue('Deliveries') : undefined
    const worker = yield* Cloudflare.Worker(app, {
      main: './benchmarks/native/worker.ts',
      compatibility: { date: compatibilityDate, flags: ['nodejs_compat'] },
      env: {
        APP: app,
        DB,
        AUTH_SECRET: Config.Redacted(prefix + '_AUTH_SECRET'),
        ORIGIN: Config.String(prefix + '_ORIGIN'),
        ...(usesService(app)
          ? {
              SERVICE_URL: Config.String(prefix + '_SERVICE_URL'),
              SERVICE_TOKEN: Config.Redacted(prefix + '_SERVICE_TOKEN'),
            }
          : {}),
        ...(app === 'billing'
          ? {
              WEBHOOK_SECRET: Config.Redacted('BILLING_WEBHOOK_SECRET'),
              PRO_PRICE_ID: Config.String('BILLING_PRO_PRICE_ID'),
            }
          : {}),
        ...(queue ? { JOBS: queue } : {}),
      },
    })
    if (queue) {
      yield* Cloudflare.Queues.Consumer('DeliverReports', {
        queueId: queue.queueId,
        scriptName: worker.workerName,
        settings: { batchSize: 1, maxRetries: queueRetries },
      })
    }
    urls[app] = worker.url
  }
  return urls
})

export default Alchemy.Stack(
  'SaasBench',
  { providers: Cloudflare.providers(), state: Cloudflare.state() },
  resources,
)
