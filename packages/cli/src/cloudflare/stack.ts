import * as Cloudflare from '@alchemy.run/cloudflare'
import * as Alchemy from 'alchemy'
import { passphraseEncryption } from 'alchemy/State/PassphraseEncryption'
import { Config, Effect, Layer } from 'effect'
import { join } from 'node:path'

export function cloudflare(name: string, account: string, origin: string) {
  return Alchemy.Stack(name, {
    providers: Cloudflare.providers(),
    state: Alchemy.localState().pipe(Layer.provide(passphraseEncryption()), Layer.orDie),
  }, Effect.gen(function* () {
    const credentials = yield* Cloudflare.CloudflareEnvironment.current
    if (credentials.accountId !== account) {
      return yield* Effect.die(new Error('Cloudflare account mismatch'))
    }
    const DB = yield* Cloudflare.D1.Database('Database', {
      name,
      migrations: join(import.meta.dirname, 'migrations'),
    })
    const worker = yield* Cloudflare.Worker('Worker', {
      name,
      main: join(import.meta.dirname, 'worker.ts'),
      compatibility: { date: '2026-12-01', flags: ['nodejs_compat'] },
      workersDev: { enabled: true, previewsEnabled: false },
      env: { DB, APP_ORIGIN: origin, BETTER_AUTH_SECRET: Config.Redacted('BETTER_AUTH_SECRET') },
    })
    return { url: worker.url, databaseId: DB.databaseId }
  }))
}
