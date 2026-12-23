import * as Effect from 'effect/Effect'
import { Miniflare } from 'miniflare'

/** A fresh local D1 database, stopped when its scope closes. */
export const localD1 = Effect.gen(function* () {
  const flare = yield* Effect.acquireRelease(
    Effect.sync(
      () =>
        new Miniflare({
          workers: [
            {
              config: {
                name: 'local-d1',
                compatibilityDate: '2026-12-01',
                env: { DB: { type: 'd1' } },
                manifest: {
                  mainModule: 'index.mjs',
                  modulesRoot: '/',
                  modules: {
                    'index.mjs': {
                      type: 'esm',
                      contents: 'export default { fetch: () => new Response() }',
                    },
                  },
                },
              },
            },
          ],
        }),
    ),
    (instance) => Effect.promise(() => instance.dispose()),
  )
  return (yield* Effect.promise(() => flare.getD1Database('DB'))) as never
})
