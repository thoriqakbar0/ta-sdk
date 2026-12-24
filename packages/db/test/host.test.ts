import * as Domain from '@alchemy.run/domain'
import { createTables, Database, writeFailed } from '@ta-sdk/db'
import { D1 } from '@ta-sdk/db/d1'
import { SQLite } from '@ta-sdk/db/sqlite'
import { describe, expect, it } from '@effect/vitest'
import * as Deferred from 'effect/Deferred'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import * as Schema from 'effect/Schema'
import { databaseHost, type RowMapping } from '../src/host.ts'
import { integer, sqliteTable, text } from 'drizzle-orm/sqlite-core'
import { localD1 } from './local-d1.fixture.test.ts'

class Added extends Domain.Event('Added', { id: Schema.String, total: Schema.Int }) {}
class AlreadyAdded extends Domain.Rejection('AlreadyAdded') {}
/** Records nothing when `by` is 0. */
class Add extends Domain.Command('Add', {
  input: { id: Schema.String, by: Schema.Int },
  events: [Added],
  reply: { total: Schema.Int },
}) {}
class AddOnce extends Domain.Command('AddOnce', {
  input: { id: Schema.String },
  events: [Added],
  rejects: [AlreadyAdded],
}) {}
class Counter extends Domain.Aggregate('Counter', {
  id: Schema.String,
  state: Schema.Struct({ total: Schema.Int }),
  initial: { total: 0 },
  commands: [Add, AddOnce],
  keyOf: (command) => command.id,
  decide: {
    Add: (state, { id, by }) => (by === 0 ? [] : [new Added({ id, total: state.total + by })]),
    AddOnce: (state, { id }) => (state.total > 0 ? new AlreadyAdded() : [new Added({ id, total: 1 })]),
  },
  evolve: { Added: (_, { total }) => ({ total }) },
  reply: { Add: (state) => ({ total: state.total }) },
}) {}
class Counting extends Domain.Model('Counting', { aggregates: [Counter] }) {}

const table = sqliteTable('counter', { id: text().primaryKey(), total: integer().notNull() })
const counterRows: RowMapping = {
  table,
  links: [],
  isReadable: () => false,
  stateOf: ({ total }) => ({ total: total as number }),
  rows: (drizzle, event) => {
    const { id, total } = event as { readonly id: string; readonly total: number }
    const row = drizzle.insert(table).values({ id, total })
    return [row.onConflictDoUpdate({ target: table.id, set: { total } }).toSQL()]
  },
  refused: () => undefined,
}
const app = Counting.layer(Layer.empty).pipe(
  Layer.provide(databaseHost(new Map([['Counter', counterRows]]))),
  Layer.provide(Domain.InMemory),
)

const databases: ReadonlyArray<readonly [string, Layer.Layer<Database>]> = [
  ['SQLite', Layer.orDie(SQLite.layer({ filename: ':memory:' }))],
  ['local D1', Layer.orDie(Layer.unwrap(Effect.map(localD1, D1.layer)))],
]

for (const [name, database] of databases) {
  const raced = Layer.effect(
    Database,
    Effect.gen(function* () {
      const real = yield* Database
      yield* Effect.orDie(createTables([]))
      yield* Effect.orDie(real.execute('CREATE TABLE counter (id text PRIMARY KEY, total integer NOT NULL)'))
      return real
    }),
  ).pipe(Layer.provide(database))

  /** Holds the first process's write until the second has finished its own. */
  const overlap = <A, B, E, E2, R, R2>(slow: Effect.Effect<A, E, R>, fast: Effect.Effect<B, E2, R2>) =>
    Effect.gen(function* () {
      const real = yield* Database
      const waiting = yield* Deferred.make<void>()
      const go = yield* Deferred.make<void>()
      let held = false
      const holding: Database['Service'] = {
        ...real,
        write: (queries) =>
          Effect.suspend(() => {
            if (held) return real.write(queries)
            held = true
            return Deferred.succeed(waiting, undefined).pipe(
              Effect.andThen(Deferred.await(go)),
              Effect.andThen(real.write(queries)),
            )
          }),
      }
      const slowProcess = slow.pipe(
        Effect.provide(app, { local: true }),
        Effect.provideService(Database, holding),
      )
      const fastProcess = Deferred.await(waiting).pipe(
        Effect.andThen(fast.pipe(Effect.provide(app, { local: true }))),
        Effect.ensuring(Deferred.succeed(go, undefined)),
      )
      return yield* Effect.all([slowProcess, fastProcess], { concurrency: 2 })
    })

  const send = (command: Add, commandId?: string) =>
    Effect.flatMap(Counter, (counters) =>
      counters.send(command, commandId === undefined ? undefined : { commandId }),
    )

  describe(`overlapping commands on ${name}`, () => {
    it.live(
      'a resend that overlaps its first attempt gets the same receipt',
      () =>
        Effect.gen(function* () {
          const once = Effect.flatMap(Counter, (counters) =>
            counters.send(new AddOnce({ id: 'a' }), { commandId: 'request-1' }),
          )
          const [slow, fast] = yield* overlap(once, once)
          expect(slow).toEqual(fast)
        }).pipe(Effect.provide(raced)),
      30_000,
    )

    it.live(
      'a command that records nothing never overwrites newer state',
      () =>
        Effect.gen(function* () {
          yield* overlap(send(new Add({ id: 'a', by: 0 })), send(new Add({ id: 'a', by: 5 })))
          const next = yield* send(new Add({ id: 'a', by: 1 })).pipe(
            Effect.provide(app, { local: true }),
          )
          expect(next).toMatchObject({ version: 2, reply: { total: 6 } })
          // It is remembered even on an instance that has no events yet.
          const quiet = send(new Add({ id: 'b', by: 0 }), 'request-2').pipe(
            Effect.provide(app, { local: true }),
          )
          expect(yield* quiet).toEqual(yield* quiet)
        }).pipe(Effect.provide(raced)),
      30_000,
    )
  })
}

it('a failure that is not a unique violation names no columns', () => {
  expect(writeFailed(new Error('disk full')).unique).toBeUndefined()
})
