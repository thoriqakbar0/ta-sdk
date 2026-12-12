import { randomBytes } from 'node:crypto'
import { once } from 'node:events'
import { fileURLToPath } from 'node:url'
import { startSandbox } from 'ta-sdk/testing'

const app = await startSandbox({
  main: fileURLToPath(new URL('./worker.ts', import.meta.url)),
  migrations: fileURLToPath(new URL('./migrations', import.meta.url)),
  bindings: { ORIGIN: '', AUTH_SECRET: randomBytes(32).toString('hex') },
})
try {
  console.log(app.origin)
  console.log('Local D1 is temporary. Press Enter to discard this session.')
  // Miniflare owns SIGINT and SIGTERM. Normal interactive shutdown awaits disposal.
  await once(process.stdin, 'data')
} finally {
  process.stdin.pause()
  await app.dispose()
}
