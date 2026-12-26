import * as Domain from '@alchemy.run/domain'
import { CurrentActor } from '@ta-sdk/core'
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
import { appOn, list, organisation, Project, Unit } from './branches.fixture.test.ts'
import { as } from './databases.fixture.test.ts'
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

const table = sqliteTable('counter', { id: text().primaryKey(), scope: text().notNull(), total: integer().notNull() })
const counterRows: RowMapping = {
  table,
  links: [],
  access: undefined,
  isReadable: () => false,
  stateOf: ({ total }) => ({ total: total as number }),
  rows: (drizzle, event, { scope }) => {
    const { id, total } = event as { readonly id: string; readonly total: number }
    const row = drizzle.insert(table).values({ id, scope, total })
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
      yield* Effect.orDie(real.execute('CREATE TABLE counter (id text PRIMARY KEY, scope text NOT NULL, total integer NOT NULL)'))
      return real
    }),
  ).pipe(Layer.provide(database))

  const asAna = Effect.provideService(CurrentActor, { id: 'ana', scope: 'team' })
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
    it.live('rolls back a late projection failure and projects a retried command once', () =>
      Effect.gen(function* () {
        const db = yield* Database
        yield* db.execute('CREATE TABLE versions (revision integer PRIMARY KEY)')
        let fail = true
        const projected = Counting.layer(Layer.empty).pipe(
          Layer.provide(databaseHost(new Map([['Counter', counterRows]]), ({ revision }) => [
            { sql: 'INSERT INTO versions VALUES (?)', params: [revision] },
            ...(fail ? [{ sql: 'INSERT INTO versions VALUES (?)', params: [revision] }] : []),
          ])),
          Layer.provide(Domain.InMemory),
        )
        const once = send(new Add({ id: 'a', by: 2 }), 'one')
        const counts = Effect.forEach(['counter', 'ta_events', 'ta_receipts', 'versions'], (table) =>
          db.read({ sql: 'SELECT count(*) AS n FROM ' + table, params: [] }).pipe(
            Effect.map(rows => rows[0]!.n),
          ))
        const result = yield* Effect.exit(once.pipe(Effect.provide(projected)))
        expect(result._tag).toBe('Failure')
        expect(yield* counts).toEqual([0, 0, 0, 0])
        fail = false
        const first = yield* once.pipe(Effect.provide(projected))
        expect(yield* once.pipe(Effect.provide(projected))).toEqual(first)
        expect(yield* counts).toEqual([1, 1, 1, 1])
      }).pipe(asAna, Effect.provide(raced)), 30_000)

    it.live(
      'a resend that overlaps its first attempt gets the same receipt',
      () =>
        Effect.gen(function* () {
          const once = Effect.flatMap(Counter, (counters) =>
            counters.send(new AddOnce({ id: 'a' }), { commandId: 'request-1' }),
          )
          const [slow, fast] = yield* overlap(once, once)
          expect(slow).toEqual(fast)
        }).pipe(asAna, Effect.provide(raced)),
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
        }).pipe(asAna, Effect.provide(raced)),
      30_000,
    )
  })
}

for (const [name, database] of databases) {
  describe(`a command sent again on ${name}`, () => {
    const Hosted = Domain.Model('Org', { aggregates: list.map(({ definition }) => definition.aggregate) } as never) as any
    const host = Hosted.layer(Layer.empty).pipe(
      Layer.provide(databaseHost(new Map(list.map(({ definition }) => [definition.name, definition.mapping])))),
      Layer.provide(Domain.InMemory),
    )
    /** Sends one command under an ID, which no app can do yet. */
    const send = (caller: typeof CurrentActor.Service, tag: string, input: object, commandId: string) =>
      Effect.gen(function* () {
        const { aggregate } = Project.definition as any
        const command = aggregate.definition.commands.find((one: any) => one.tag === tag)
        const projects = yield* aggregate
        const answer: any = yield* Effect.result(projects.send(new command(input), { commandId }))
        return answer._tag === 'Success' ? answer.success.reply : answer.failure._tag
      }).pipe(Effect.provideService(CurrentActor, caller), Effect.provide(host)) as Effect.Effect<any>

    it.live(
      'gets the old answer only from a caller who still reaches the record',
      () =>
        Effect.gen(function* () {
          const { berlin, london, inBerlin } = yield* organisation
          const { id } = inBerlin.project
          const ana = { id: 'ana', scope: 'team' }
          const greta = { ...ana, id: 'greta', within: [berlin.id] }
          const other = { id: 'ben', scope: 'other' }
          const update = { id, revision: 1, changes: { title: 'Secret plan' } }
          const create = { id: 'project_mine', fields: { title: 'Mine', unitId: berlin.id } }
          const sends = [['UpdateProject', update], ['CreateProject', create]] as const
          for (const [tag, input] of sends) {
            const first = yield* send(greta, tag, input, tag)
            expect(first.title).toBe(tag === 'UpdateProject' ? 'Secret plan' : 'Mine')
            for (const caller of [greta, ana]) expect(yield* send(caller, tag, input, tag)).toEqual(first)
            expect(yield* send(other, tag, input, tag)).toBe('NotFound')
          }
          expect(yield* send(greta, 'UpdateProject', { ...update, changes: {} }, 'UpdateProject')).toBe('CommandIdReused')

          for (const { id } of yield* Project.where({ unitId: berlin.id }).list().pipe(as('ana'))) {
            const { revision } = yield* Project.find(id).pipe(as('ana'))
            yield* Project.update(id, { unitId: london.id }, { revision }).pipe(as('ana'))
          }
          for (const [tag, input] of sends) {
            expect(yield* send(greta, tag, input, tag)).toBe('NotFound')
            // The same ID with other input tells nothing either.
            expect(yield* send(greta, tag, { ...input, revision: 9 }, tag)).toBe('NotFound')
            expect((yield* send(ana, tag, input, tag)).id).toBe(input.id)
          }
        }).pipe(Effect.provide(appOn(database))) as Effect.Effect<void>,
      30_000,
    )

    it.live(
      'says nothing about a record that is gone for good to a role in one branch',
      () =>
        Effect.gen(function* () {
          const { berlin, inBerlin } = yield* organisation
          const ana = { id: 'ana', scope: 'team' }
          const greta = { ...ana, id: 'greta', within: [berlin.id] }
          const other = { id: 'ben', scope: 'other' }
          const { id } = inBerlin.project
          const update = { id, revision: 1, changes: { title: 'Secret plan' } }
          const written = yield* send(greta, 'UpdateProject', update, 'write')
          const remove = { id, revision: 2 }
          expect(yield* send(greta, 'ForceDeleteProject', remove, 'remove')).toBeUndefined()
          expect(yield* send(ana, 'ForceDeleteProject', remove, 'remove')).toBeUndefined()
          expect(yield* send(ana, 'UpdateProject', update, 'write')).toEqual(written)
          // Nobody can tell any more in which branch it was, so it reads as an ID that never existed.
          for (const caller of [greta, other]) {
            for (const [tag, input, at] of [['UpdateProject', update, 'write'], ['ForceDeleteProject', remove, 'remove']] as const) {
              expect(yield* send(caller, tag, input, at)).toBe('NotFound')
            }
          }
        }).pipe(Effect.provide(appOn(database))) as Effect.Effect<void>,
      30_000,
    )
  })
}

it('a failure that is not a unique violation names no columns', () => {
  expect(writeFailed(new Error('disk full')).unique).toBeUndefined()
})
