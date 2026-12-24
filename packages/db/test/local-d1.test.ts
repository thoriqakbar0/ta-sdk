import { execFileSync, spawn } from 'node:child_process'
import { once } from 'node:events'
import { Database } from '@ta-sdk/db'
import { D1 } from '@ta-sdk/db/d1'
import { expect, it } from '@effect/vitest'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import { names } from './d1-server.fixture.test.ts'
import { localD1 } from './local-d1.fixture.test.ts'

const slow = 60_000
const fresh = Layer.unwrap(Effect.map(localD1, D1.layer))
const execute = (statement: string) => Effect.flatMap(Database, (database) => database.execute(statement))
// Fails when the table is there already, or anything else of that name.
const claim = execute('CREATE TABLE claimed (by text)')
/** The servers this process started and that still run. */
const childrenOf = (pid: number) => {
  const listed = execFileSync('ps', ['-A', '-o', 'pid=,ppid=,args='], { encoding: 'utf8' })
  return listed.split('\n').flatMap((line) => {
    const [, id, parent, command = ''] = /^\s*(\d+)\s+(\d+)\s+(.*)/.exec(line) ?? []
    return Number(parent) === pid && command.includes('workerd') ? [Number(id)] : []
  })
}
const isRunning = (pid: number) => {
  try {
    return process.kill(pid, 0)
  } catch {
    return false
  }
}

it.live('gives every test an empty database, however many there are', () =>
  Effect.gen(function* () {
    // Side by side, and more than one server holds.
    yield* Effect.forEach(Array.from({ length: names.length + 2 }), () => Effect.provide(claim, fresh), {
      concurrency: 8,
    })
    expect(childrenOf(process.pid)).toHaveLength(2)
  }), slow)

it.live('gives an empty database after a test that failed or was interrupted', () =>
  Effect.gen(function* () {
    const failed = yield* Effect.exit(Effect.andThen(claim, Effect.die('failed')).pipe(Effect.provide(fresh)))
    expect(failed._tag).toBe('Failure')
    yield* Effect.andThen(claim, Effect.never).pipe(Effect.provide(fresh), Effect.timeoutOption(500))
    yield* Effect.provide(claim, fresh)
  }), slow)

it.live('gives an empty database after a test that ended the server', () =>
  Effect.gen(function* () {
    yield* Effect.provide(claim, fresh)
    for (const pid of childrenOf(process.pid)) process.kill(pid, 'SIGKILL')
    yield* Effect.sleep(200)
    yield* Effect.provide(claim, fresh)
  }), slow)

it('ends the server when the tests that started it are killed', async () => {
  const script = `
    import('./d1-server.fixture.test.ts').then(async ({ names, start }) => {
      await (await start().getD1Database(names[0])).prepare('SELECT 1').all()
      console.log('started')
      setInterval(() => {}, 1000)
    })`
  const tests = spawn(process.execPath, ['-e', script], {
    cwd: import.meta.dirname,
    stdio: ['ignore', 'pipe', 'inherit'],
  })
  const ended = once(tests, 'exit').then(([code]) => Promise.reject(new Error(`It ended with ${code}`)))
  await Promise.race([once(tests.stdout, 'data'), ended])
  const [server] = childrenOf(tests.pid!)
  expect(isRunning(server!)).toBe(true)
  tests.kill('SIGKILL')
  await expect.poll(() => isRunning(server!), { timeout: 10_000 }).toBe(false)
}, slow)
