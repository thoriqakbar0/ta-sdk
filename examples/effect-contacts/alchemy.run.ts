import * as Cloudflare from '@alchemy.run/cloudflare'
import * as Alchemy from 'alchemy'
import { Config, Effect } from 'effect'
import { fileURLToPath } from 'node:url'

export const resources = Effect.gen(function* () {
  const DB = yield* Cloudflare.D1.Database('database', {
    migrations: fileURLToPath(new URL('./migrations', import.meta.url)),
  })
  const worker = yield* Cloudflare.Worker('app', {
    main: fileURLToPath(new URL('./worker.ts', import.meta.url)),
    compatibility: { date: '2026-07-01', flags: ['nodejs_compat'] },
    env: { DB, ORIGIN: Config.String('ORIGIN'), AUTH_SECRET: Config.Redacted('AUTH_SECRET') },
  })
  return { url: worker.url }
})

export default Alchemy.Stack(
  'EffectContacts',
  { providers: Cloudflare.providers(), state: Cloudflare.state() },
  resources,
)
