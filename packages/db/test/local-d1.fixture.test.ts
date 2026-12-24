import * as Effect from 'effect/Effect'
import type { Miniflare } from 'miniflare'
import { afterAll } from 'vitest'
import { names, start } from './d1-server.fixture.test.ts'

const servers: Array<Miniflare> = []
let unused: Array<string> = []

/** The next database that nobody has had. Every one is checked, so no test can start with what another left. */
const next = async () => {
  if (unused.length === 0) {
    servers.push(start())
    unused = [...names]
  }
  const name = unused.shift()!
  const database = await servers.at(-1)!.getD1Database(name)
  const { results } = await database.prepare('SELECT name FROM sqlite_master').all()
  if (results.length > 0) throw new Error(`${name} is not empty: ${JSON.stringify(results)}`)
  return database
}

afterAll(() => Promise.all(servers.map((server) => server.dispose())))

/**
 * An empty local D1 database that no other test has had or gets. The tests of one file share its
 * server, because starting one takes most of the time of a test.
 */
export const localD1 = Effect.map(Effect.promise(next), (database) => database as never)
