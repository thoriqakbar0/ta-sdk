import { createRequire } from 'node:module'
import { Miniflare } from 'miniflare'

/** A server names its databases when it starts, so it starts with more than most files need. */
export const names = Array.from({ length: 40 }, (_, at) => `DB${at}`)

// Miniflare starts what this names, and that starts the server Miniflare brings along.
const { default: workerd } = createRequire(import.meta.resolve('miniflare'))('workerd') as { default: string }
process.env['WORKERD'] = workerd
process.env['MINIFLARE_WORKERD_PATH'] = `${import.meta.dirname}/workerd.sh`

/** Starts a server with an empty local D1 database for each name, kept in memory. */
export const start = () =>
  new Miniflare({
    workers: [
      {
        config: {
          name: 'local-d1',
          compatibilityDate: '2026-12-01',
          env: Object.fromEntries(names.map((name) => [name, { type: 'd1' as const, id: name }])),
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
  })
