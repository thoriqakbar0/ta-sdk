import { AccessEvidence } from '@ta-sdk/core'
import {
  boolean,
  createTables,
  Database,
  datetime,
  expose,
  integer,
  model,
  models,
  number,
  Operations,
  type Page,
  text,
} from '@ta-sdk/db'
import { describe, expect, expectTypeOf, it } from '@effect/vitest'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import * as Stream from 'effect/Stream'
import { as, databases, tagOf } from './databases.fixture.test.ts'

const Deal = model('Deal', {
  title: text.editable(),
  seats: integer.default(1).editable(),
  amount: number.nullable().optional().editable(),
  owner: text.optional().editable(),
  seen: datetime.nullable().optional().editable(),
  hot: boolean.default(false).editable(),
  secret: text.default('hidden'),
}).actions({ heat: { set: { hot: true } } })
const Task = model('Task', { title: text.editable() })
const wideFields = Array.from({ length: 46 }, (_, index) => [`f${index}`, integer.default(0).editable()])
const Wide = model('Wide', Object.fromEntries(wideFields))
const list = [Deal, Task, Wide]

/** Ana's right to list ends once this many calls have been checked. */
let callsLeft = Infinity
const evidence = Layer.succeed(AccessEvidence, {
  resolve: (headers) =>
    Effect.sync(() => {
      callsLeft -= 1
      const all = list.flatMap(({ definition }) => definition.operations)
      return { actor: { id: headers['x-actor'] ?? '' }, grants: new Set(callsLeft >= 0 ? all : []) }
    }),
})
const app = models('Crm', list).pipe(Layer.provide(evidence))
type Order = Parameters<typeof Deal.orderBy>[0]

/** Reads every page by its cursor, and checks that each numbered page is the same. */
const walk = Effect.fnUntraced(function* (query: ReturnType<typeof Deal.where>, limit: number) {
  const total = yield* query.count()
  const found: Array<unknown> = []
  let after: string | null | undefined
  for (let page = 1; after !== null; page += 1) {
    const read = yield* query.paginate({ limit, ...(after ? { after } : {}) })
    expect(yield* query.paginate({ limit, page })).toEqual(read)
    found.push(...read.items)
    expect(read.hasMore).toBe(found.length < total)
    after = read.nextCursor
  }
  return found
})

/** Copies the one deal there is, because a thousand creates take a minute. */
const copies = (last: number) =>
  Effect.gen(function* () {
    const { execute } = yield* Database
    yield* execute(`
      with recursive n(i) as (select 2 union all select i + 1 from n where i < ${last})
      insert into deal (id, scope, revision, createdAt, updatedAt, title, seats, hot, secret)
      select 'deal_' || i, scope, 1, createdAt, updatedAt, title, i, hot, secret from deal, n
    `)
  })

for (const [name, database] of databases) {
  const migrated = Layer.effectDiscard(Effect.orDie(createTables(list))).pipe(
    Layer.provideMerge(database),
  )
  const slow = 60_000

  describe(name, () => {
    it.live(
      'gives the same records in the same order as a list, whatever sorts them',
      () =>
        Effect.gen(function* () {
          const early = new Date('2026-01-01T00:00:00.001Z')
          const late = new Date('2026-01-01T00:00:00.002Z')
          const rows = [
            { title: 'a', seats: 2, amount: 0.1, owner: 'Zed', seen: late },
            { title: 'b', seats: 1, amount: 0.1 + 0.2, owner: 'amy', hot: true },
            { title: 'c', seats: 2, amount: null, owner: 'Bob', seen: early },
            { title: 'd', seats: 1, amount: 0.3, seen: early, hot: true },
            { title: 'e', seats: 2, amount: null, owner: '👍"\\ o\'k', seen: late },
            { title: 'f', seats: 1, amount: -1e-9 },
            { title: 'g', seats: 2, amount: 0.1, owner: 'Zed' },
          ]
          // Made at once, so some share the same creation time.
          yield* Effect.all(rows.map((row) => Deal.create(row)), { concurrency: 'unbounded' })
          yield* Deal.create({ title: 'hers' }).pipe(as('ben'))

          const orders: ReadonlyArray<Order> = [
            {},
            { id: 'desc' },
            { createdAt: 'desc' },
            { hot: 'desc' },
            { owner: 'asc' },
            { owner: 'desc' },
            { amount: 'asc' },
            { amount: 'desc' },
            { seen: 'asc', seats: 'desc' },
            { seen: 'desc', owner: 'desc', amount: 'asc' },
            { seats: 'desc', owner: 'asc', title: 'desc' },
          ]
          for (const [index, order] of orders.entries()) {
            const all = yield* Deal.orderBy(order).list()
            expect(all).toHaveLength(rows.length)
            expect(yield* walk(Deal.orderBy(order), 3), JSON.stringify(order)).toEqual(all)
            const some = Deal.where({ seats: 1 + (index % 2) }).orderBy(order)
            expect(yield* walk(some, 1), JSON.stringify(order)).toEqual(yield* some.list())
          }
          // A last page that is exactly full has nothing after it.
          expect(yield* walk(Deal.where({}), rows.length)).toHaveLength(rows.length)
          const none = { items: [], hasMore: false, nextCursor: null }
          expect(yield* Deal.where({ title: 'hers' }).paginate()).toEqual(none)
          expect(yield* Deal.paginate({ page: 99 })).toEqual(none)
          // A record on a page carries its actions.
          const [first] = (yield* Deal.where({ title: 'a' }).paginate()).items
          expect(yield* first!.heat()).toMatchObject({ hot: true })
        }).pipe(as('ana'), Effect.provide(app), Effect.provide(migrated)),
      slow,
    )

    it.live(
      'reads on from its place when records come and go',
      () =>
        Effect.gen(function* () {
          for (const seats of [1, 3, 5]) yield* Deal.create({ title: `${seats}`, seats })
          const query = Deal.orderBy({ seats: 'asc' })
          const { items, nextCursor } = yield* query.paginate({ limit: 2 })
          yield* Deal.delete(items[1]!)
          yield* Deal.create({ title: '2', seats: 2 })
          yield* Deal.create({ title: '4', seats: 4 })
          const rest = yield* query.paginate({ after: nextCursor! })
          expect(rest.items.map(({ title }) => title)).toEqual(['4', '5'])
        }).pipe(as('ana'), Effect.provide(app), Effect.provide(migrated)),
      slow,
    )

    it.live(
      'refuses a cursor of another query or caller, and any page it cannot give',
      () =>
        Effect.gen(function* () {
          for (const title of ['a', 'b', 'c']) {
            yield* Deal.create({ title })
            yield* Deal.create({ title }).pipe(as('ben'))
            yield* Task.create({ title })
          }
          const query = Deal.where({ seats: 1, title: { not: 'x' } }).orderBy({ title: 'asc' })
          const { nextCursor } = yield* query.paginate({ limit: 1 })
          const after = nextCursor!
          // The same conditions in another order are the same query.
          const same = Deal.where({ title: { not: 'x' } }).where({ seats: 1 }).orderBy({ title: 'asc' })
          expect((yield* same.paginate({ after })).items).toHaveLength(2)

          const others: ReadonlyArray<Effect.Effect<unknown, { _tag: string }, Operations>> = [
            query.paginate({ after }).pipe(as('ben')),
            query.where({ hot: false }).paginate({ after }),
            Deal.where({ seats: 1 }).orderBy({ title: 'asc' }).paginate({ after }),
            Deal.where({ seats: 1, title: { not: 'x' } }).orderBy({ title: 'desc' }).paginate({ after }),
            Deal.where({ seats: 1, title: { not: 'x' } }).paginate({ after }),
            Task.paginate({ after }),
            query.paginate({ after: '' }),
            query.paginate({ after: 'nonsense' }),
            query.paginate({ after: `${after}A` }),
            query.paginate({ after: after.slice(0, -4) }),
            query.paginate({ after, page: 2 }),
            query.paginate({ after: null as never }),
            query.paginate({ limit: 0 }),
            query.paginate({ limit: 251 }),
            query.paginate({ limit: 1.5 }),
            query.paginate({ page: 0 }),
            query.paginate({ cursor: after } as {}),
            Deal.where({ secret: 'hidden' } as {}).paginate(),
          ]
          for (const [index, other] of others.entries()) {
            expect(yield* tagOf(other), `case ${index}`).toBe('InvalidInput')
          }
          expect(yield* Effect.flip(Task.paginate({ after }))).toMatchObject({
            issue: 'after: Not a cursor of this query. Keep the same filter and order, or start without it.',
          })
        }).pipe(as('ana'), Effect.provide(app), Effect.provide(migrated)),
      slow,
    )

    it.live(
      'either gives every page of a large query or refuses the first',
      () =>
        Effect.gen(function* () {
          for (let index = 0; index < 3; index += 1) yield* Wide.create({})
          const sortedBy = (length: number, conditions: number) => {
            const way = (index: number) => (index % 2 ? 'asc' : 'desc')
            const order = wideFields.slice(0, length).map(([key], index) => [key, way(index)])
            const query = Array.from({ length: conditions }).reduce<ReturnType<typeof Wide.where>>(
              (narrowed) => narrowed.where({ f45: { min: 0 } } as {}),
              Wide.where({}),
            )
            return query.orderBy(Object.fromEntries(order))
          }
          for (const query of [sortedBy(45, 0), sortedBy(20, 50), sortedBy(1, 50)]) {
            const { nextCursor } = yield* query.paginate({ limit: 1 })
            expect((yield* query.paginate({ after: nextCursor! })).items).toHaveLength(2)
          }
          for (const query of [sortedBy(46, 0), sortedBy(21, 49)]) {
            expect(yield* Effect.flip(query.paginate())).toMatchObject({
              _tag: 'InvalidInput',
              issue: expect.stringContaining('Each field that sorts pages counts as two.'),
            })
            expect(yield* query.list()).toHaveLength(3)
          }
        }).pipe(as('ana'), Effect.provide(app), Effect.provide(migrated)),
      slow,
    )

    it.live(
      'streams past what a list returns, and checks access on every batch',
      () =>
        Effect.gen(function* () {
          yield* Deal.create({ title: 'deal' })
          yield* copies(1001)
          const query = Deal.orderBy({ seats: 'desc' })
          const seats = yield* query.stream().pipe(
            Stream.map((deal) => deal.seats),
            Stream.runCollect,
          )
          expect(Array.from(seats)).toEqual(Array.from({ length: 1001 }, (_, index) => 1001 - index))
          expect(yield* query.paginate()).toMatchObject({ items: { length: 50 }, hasMore: true })

          // Two batches are allowed, and the third is not.
          const seen: Array<number> = []
          callsLeft = 2
          const stopped = yield* query.stream().pipe(
            Stream.runForEach((deal) => Effect.sync(() => seen.push(deal.seats))),
            Effect.flip,
            Effect.ensuring(Effect.sync(() => (callsLeft = Infinity))),
          )
          expect(stopped).toMatchObject({ _tag: 'AccessDenied', operation: 'ListDeal' })
          expect(seen).toHaveLength(500)

          // Taking a few reads no more than the batch they are in.
          callsLeft = 1
          const few = yield* query.stream().pipe(
            Stream.take(3),
            Stream.runCollect,
            Effect.ensuring(Effect.sync(() => (callsLeft = Infinity))),
          )
          expect(Array.from(few)).toHaveLength(3)
        }).pipe(as('ana'), Effect.provide(app), Effect.provide(migrated)),
      slow,
    )

    it.live(
      'lets agents page with JSON',
      () =>
        Effect.gen(function* () {
          const seen = '2026-01-01T10:00:00.000Z'
          for (const title of ['a', 'b', 'c']) yield* Deal.create({ title, seen: new Date(seen) })
          const [tool] = expose(Deal, ['list'])
          const run = (input: object) => tool!.run(input) as Effect.Effect<Page<{ title: string }>, any, Operations>
          const query = { where: { seen: { min: seen } }, orderBy: { seen: 'desc', title: 'desc' }, limit: 2 }
          const first = yield* run(query)
          expect(first).toMatchObject({ items: [{ title: 'c' }, { title: 'b' }], hasMore: true })
          const next = yield* run({ ...query, after: first.nextCursor })
          expect(next).toMatchObject({ items: [{ title: 'a' }], hasMore: false, nextCursor: null })
          for (const input of [{ after: first.nextCursor }, { limit: 251 }, { page: 2 }, { after: null }]) {
            expect(yield* tagOf(run(input)), JSON.stringify(input)).toBe('InvalidInput')
          }
        }).pipe(as('ana'), Effect.provide(app), Effect.provide(migrated)),
      slow,
    )
  })
}

it('has types that say what a page and a stream give', () => {
  type Deals = Effect.Success<ReturnType<typeof Deal.paginate>>
  expectTypeOf<Deals['items'][number]['title']>().toEqualTypeOf<string>()
  expectTypeOf<Deals['nextCursor']>().toEqualTypeOf<string | null>()
  expectTypeOf<Effect.Error<ReturnType<typeof Deal.paginate>>['_tag']>().toEqualTypeOf<
    'AccessDenied' | 'InvalidInput' | 'InvalidRecord'
  >()
  expectTypeOf<Stream.Error<ReturnType<typeof Deal.stream>>['_tag']>().toEqualTypeOf<
    'AccessDenied' | 'InvalidRecord'
  >()
  // @ts-expect-error the last page has no cursor, so check before reading on
  Deal.paginate({ after: null })
})
