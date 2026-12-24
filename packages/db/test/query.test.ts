import { AccessEvidence, type NotFound } from '@ta-sdk/core'
import {
  belongsTo,
  boolean,
  createTables,
  Database,
  date,
  datetime,
  expose,
  inspect,
  integer,
  model,
  models,
  number,
  oneOf,
  Operations,
  text,
} from '@ta-sdk/db'
import { describe, expect, expectTypeOf, it } from '@effect/vitest'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import { as, databases, tagOf } from './databases.fixture.test.ts'

const Company = model('Company', { name: text.editable() })
const Deal = model('Deal', {
  title: text.min(2).editable(),
  stage: oneOf('open', 'won', 'lost').default('open').editable(),
  seats: integer.min(1).editable(),
  amount: number.nullable().optional().editable(),
  owner: text.optional().editable(),
  closes: date.nullable().optional().editable(),
  seen: datetime.nullable().optional().editable(),
  hot: boolean.default(false).editable(),
  company: belongsTo(Company).nullable().optional().editable(),
  secret: text.default('hidden'),
}).actions({ win: { set: { stage: 'won' } } })
const list = [Company, Deal]

const evidence = Layer.succeed(AccessEvidence, {
  resolve: (headers) => {
    const id = headers['x-actor'] ?? ''
    const all = list.flatMap(({ definition }) => definition.operations)
    const grants = id === 'finder' ? ['FindDeal'] : id === 'lister' ? ['ListDeal'] : all
    return Effect.succeed({ actor: { id }, grants: new Set(grants) })
  },
})
const app = models('Crm', list).pipe(Layer.provide(evidence))
type Filter = Parameters<typeof Deal.where>[0]

for (const [name, database] of databases) {
  const migrated = Layer.effectDiscard(Effect.orDie(createTables(list))).pipe(
    Layer.provideMerge(database),
  )
  const slow = 60_000

  describe(name, () => {
    it.live(
      'finds exactly the records that match',
      () =>
        Effect.gen(function* () {
          const acme = yield* Company.create({ name: 'Acme' })
          const early = new Date('2026-01-01T00:00:00.001Z')
          const late = new Date('2026-01-01T00:00:00.002Z')
          const a = yield* Deal.create({ title: 'aa', seats: 1, amount: 0.1, owner: 'Ana', closes: '2026-01-31', seen: early })
          const b = yield* Deal.create({ title: 'bb', seats: 5, amount: 0.3, owner: 'ana', closes: '2026-02-01', seen: late, stage: 'won' })
          const c = yield* Deal.create({ title: 'cc', seats: 9, hot: true, companyId: acme.id })
          yield* Deal.create({ title: 'aa', seats: 1 }).pipe(as('ben'))

          const cases: ReadonlyArray<readonly [Filter, string]> = [
            [{}, 'aa bb cc'],
            [{ title: 'aa' }, 'aa'],
            [{ title: 'AA' }, ''],
            // Limits hold for what is stored, not for what is asked.
            [{ title: '' }, ''],
            [{ seats: { min: 0 } }, 'aa bb cc'],
            [{ seats: { min: 1, max: 5 } }, 'aa bb'],
            [{ seats: { min: 2, not: 9 } }, 'bb'],
            [{ seats: { oneOf: [1, 9] } }, 'aa cc'],
            [{ seats: { oneOf: [] } }, ''],
            [{ stage: 'open', hot: true }, 'cc'],
            [{ hot: { oneOf: [false] } }, 'aa bb'],
            [{ stage: { oneOf: ['won', 'lost'] } }, 'bb'],
            [{ amount: 0.1 }, 'aa'],
            [{ amount: { oneOf: [0.3, null] } }, 'bb cc'],
            [{ amount: { max: 100 } }, 'aa bb'],
            [{ amount: null }, 'cc'],
            [{ amount: { not: null } }, 'aa bb'],
            [{ owner: 'ana' }, 'bb'],
            [{ owner: null }, 'cc'],
            [{ owner: { not: 'ana' } }, 'aa cc'],
            [{ closes: { min: '2026-02-01' } }, 'bb'],
            [{ seen: early }, 'aa'],
            [{ seen: { min: late } }, 'bb'],
            [{ seen: { oneOf: [early, null] } }, 'aa cc'],
            [{ companyId: acme.id }, 'cc'],
            [{ companyId: { not: acme.id } }, 'aa bb'],
            [{ id: b.id }, 'bb'],
            [{ id: { oneOf: [a.id, c.id] } }, 'aa cc'],
            [{ revision: 1, createdAt: { min: a.createdAt, max: c.createdAt } }, 'aa bb cc'],
          ]
          for (const [filter, titles] of cases) {
            const query = Deal.where(filter)
            const expected = [a, b, c].filter(({ title }) => titles.split(' ').includes(title))
            const first = query.first().pipe(Effect.catchTag('NotFound', () => Effect.succeed('none')))
            const answers = yield* Effect.all([query.list(), query.count(), query.exists(), first], {
              concurrency: 'unbounded',
            })
            const [oldest = 'none'] = expected
            expect(answers, JSON.stringify(filter)).toEqual([
              expected,
              expected.length,
              expected.length > 0,
              oldest,
            ])
          }
          expect([yield* Deal.count(), yield* Deal.exists()]).toEqual([3, true])
          expect(yield* Deal.first()).toEqual(a)
          // A record found this way carries its actions.
          expect(yield* (yield* Deal.where({ title: 'cc' }).first()).win()).toMatchObject({ stage: 'won' })

          // Each step is a new query, so a kept one never changes.
          const open = Deal.where({ stage: 'open' })
          expect(yield* open.where({ stage: 'won' }).count()).toBe(0)
          const asked = { title: 'aa' }
          const kept = open.where(asked)
          asked.title = 'bb'
          expect((yield* kept.list()).map(({ title }) => title)).toEqual(['aa'])
          expect(yield* open.count()).toBe(1)
        }).pipe(as('ana'), Effect.provide(app), Effect.provide(migrated)),
      slow,
    )

    it.live(
      'sorts, and breaks ties by age',
      () =>
        Effect.gen(function* () {
          const rows = [['Zed', 2], ['amy', 1], ['Bob', 2], [undefined, 1]] as const
          for (const [owner, seats] of rows) {
            yield* Deal.create({ title: 'deal', seats, ...(owner ? { owner } : {}) })
            yield* Effect.sleep('2 millis')
          }
          const owners = (order: Parameters<typeof Deal.orderBy>[0]) =>
            Effect.map(Deal.orderBy(order).list(), (found) => found.map(({ owner }) => owner))
          expect(yield* owners({})).toEqual(['Zed', 'amy', 'Bob', undefined])
          expect(yield* owners({ owner: 'asc' })).toEqual([undefined, 'Bob', 'Zed', 'amy'])
          expect(yield* owners({ owner: 'desc' })).toEqual(['amy', 'Zed', 'Bob', undefined])
          expect(yield* owners({ seats: 'desc' })).toEqual(['Zed', 'Bob', 'amy', undefined])
          expect(yield* owners({ seats: 'desc', owner: 'asc' })).toEqual(['Bob', 'Zed', undefined, 'amy'])
          // The order they are named in counts, not the order the model declares them in.
          expect(yield* owners({ owner: 'asc', seats: 'desc' })).toEqual([undefined, 'Bob', 'Zed', 'amy'])
          const [first] = expose(Deal, ['first'])
          const youngest = { createdAt: 'desc', seats: 'desc' }
          for (const [orderBy, owner] of [
            [{ owner: 'desc', seats: 'desc' }, 'amy'],
            [{ seats: 'desc', owner: 'desc' }, 'Zed'],
          ] as const) {
            expect(yield* first!.run({ orderBy })).toMatchObject({ owner })
            expect((yield* Deal.orderBy(orderBy).first()).owner).toBe(owner)
          }
          expect(yield* first!.run({ orderBy: youngest })).not.toHaveProperty('owner')
          expect(yield* owners({ createdAt: 'desc' })).toEqual([undefined, 'Bob', 'amy', 'Zed'])
          const chained = Deal.orderBy({ seats: 'desc' }).orderBy({ owner: 'asc' })
          expect((yield* chained.where({ seats: 2 }).first()).owner).toBe('Bob')
          expect(yield* chained.count()).toBe(4)
        }).pipe(as('ana'), Effect.provide(app), Effect.provide(migrated)),
      slow,
    )

    it.live(
      'refuses what callers may not ask, and never matches more than was asked',
      () =>
        Effect.gen(function* () {
          yield* Deal.create({ title: 'aa', seats: 1 })
          const bad: ReadonlyArray<object> = [
            { secret: 'hidden' },
            { scope: 'owner:ana' },
            { titel: 'aa' },
            { title: undefined },
            { title: null },
            { title: {} },
            { title: { includes: 'a' } },
            { title: { min: 'a' } },
            { title: { not: undefined } },
            { seats: '1' },
            { seats: { min: null } },
            { seats: NaN },
            { seen: new Date(NaN) },
            { seen: '2026-01-01T00:00:00.000Z' },
            { closes: '2026-02-30' },
            { stage: 'opne' },
            { companyId: 'deal_1' },
            { id: { oneOf: ['company_1'] } },
          ]
          for (const filter of bad) {
            expect(yield* tagOf(Deal.where(filter as Filter).list()), JSON.stringify(filter)).toBe('InvalidInput')
          }
          for (const order of [{ secret: 'asc' }, { seats: 'up' }, { seats: undefined }]) {
            expect(yield* tagOf(Deal.orderBy(order as {}).count())).toBe('InvalidInput')
          }
          const denied = { _tag: 'AccessDenied', operation: 'ListDeal' }
          const query = Deal.where({ seats: 1 })
          const reads: ReadonlyArray<Effect.Effect<unknown, unknown, Operations>> = [
            query.list(),
            query.first(),
            query.count(),
            query.exists(),
          ]
          for (const read of reads) {
            expect(yield* Effect.flip(read.pipe(as('finder')))).toMatchObject(denied)
          }
          expect(yield* query.exists().pipe(as('lister'))).toBe(false)

          // A list of any length is one value, except for fractions, which D1 caps.
          const { id } = yield* Deal.first()
          const ids = Array.from({ length: 5000 }, (_, index) => `deal_${index}` as const)
          expect(yield* Deal.where({ id: { oneOf: [...ids, id] } }).count()).toBe(1)
          const amounts = (length: number) => ({ amount: { oneOf: Array.from({ length }, (_, i) => i / 7) } })
          const chained = (length: number) =>
            Array.from({ length }).reduce<ReturnType<typeof Deal.where>>(
              (query) => query.where({ owner: { not: 'x' } }),
              Deal.where({ seats: 1 }),
            )
          for (const full of [Deal.where(amounts(90)), chained(44).where({ title: { oneOf: ['zz'] } })]) {
            const answers = yield* Effect.all([full.list(), full.count(), full.exists(), tagOf(full.first())])
            expect(answers).toEqual([[], 0, false, 'NotFound'])
          }
          for (const [query, issue] of [
            [Deal.where(amounts(91)), '91 values'],
            [chained(50), '51 conditions'],
          ] as const) {
            for (const failed of [yield* Effect.flip(query.list()), yield* Effect.flip(query.count())]) {
              expect(failed).toMatchObject({ _tag: 'InvalidInput', issue: expect.stringContaining(issue) })
            }
          }

          // Whoever calls the operation without `where` gets the same refusals.
          const { call } = yield* Operations
          const known = { read: 'all', where: [['seats', 1]], orderBy: [['seats', 'asc']], page: {} }
          expect(yield* call('ListDeal', known)).toHaveLength(1)
          for (const [where, orderBy] of [
            [[['titel', 'aa']], []],
            [[['secret', 'hidden']], []],
            [[{ seats: 1 }], []],
            [[], [['secret', 'asc']]],
          ]) {
            const direct = yield* Effect.exit(call('ListDeal', { ...known, where, orderBy }))
            expect(direct._tag).toBe('Failure')
          }

          const odd = ['a\0b', 'a', "o'k", '%', '👍"\\']
          for (const title of odd) yield* Deal.create({ title: `${title}!`, seats: 2 })
          for (const title of odd) {
            expect((yield* Deal.where({ title: `${title}!` }).list()).map((deal) => deal.title)).toEqual([`${title}!`])
            const one = yield* Deal.where({ title: { oneOf: [`${title}!`] } }).list()
            expect(one.map((deal) => deal.title)).toEqual([`${title}!`])
          }
        }).pipe(as('ana'), Effect.provide(app), Effect.provide(migrated)),
      slow,
    )

    it.live(
      'gives agents the same filters, as JSON',
      () =>
        Effect.gen(function* () {
          const seen = new Date('2026-01-01T10:00:00.000Z')
          const a = yield* Deal.create({ title: 'aa', seats: 1, seen })
          const b = yield* Deal.create({ title: 'bb', seats: 2 })
          const tools = expose(Deal, ['list', 'first', 'count', 'exists'])
          expect(tools.map((tool) => tool.name)).toEqual(['ListDeal', 'FirstDeal', 'CountDeal', 'ExistsDeal'])
          expect(JSON.stringify(tools)).not.toContain('secret')
          const [all, first, count, exists] = tools.map(({ run }) => run) as Array<(typeof tools)[number]['run']>
          expect(yield* all!({})).toMatchObject({ items: [a, b], hasMore: false })
          expect(yield* all!({ where: { seats: { min: 2 } } })).toMatchObject({ items: [b], hasMore: false })
          expect(yield* all!({ where: { seen: { max: '2026-01-01T10:00:00Z' } } })).toMatchObject({ items: [a], hasMore: false })
          expect(yield* first!({ orderBy: { seats: 'desc' } })).toEqual(b)
          expect(yield* tagOf(first!({ where: { seats: 3 } }) as Effect.Effect<object, NotFound, Operations>)).toBe('NotFound')
          expect(yield* count!({ where: { seen: null } })).toEqual({ count: 1 })
          expect(yield* exists!({ where: { title: { oneOf: ['cc'] } } })).toEqual({ exists: false })
          const bad = [{ secret: 'hidden' }, { seen: 'May 6' }, { seen: { min: '2026-02-30T00:00:00Z' } }, { title: {} }]
          for (const where of bad) {
            const failed = yield* Effect.flip(count!({ where }))
            expect(failed, JSON.stringify(where)).toMatchObject({ _tag: 'InvalidInput' })
          }
          expect(yield* Effect.flip(count!({ orderBy: { seats: 'asc' } }))).toMatchObject({ _tag: 'InvalidInput' })
        }).pipe(as('ana'), Effect.provide(app), Effect.provide(migrated)),
      slow,
    )

    it.live(
      'counts past what a list returns',
      () =>
        Effect.gen(function* () {
          yield* Deal.create({ title: 'deal', seats: 1 })
          // Copied in the database, because a thousand creates take a minute.
          const { execute } = yield* Database
          yield* execute(`
            with recursive n(i) as (select 2 union all select i + 1 from n where i < 1001)
            insert into deal (id, scope, revision, createdAt, updatedAt, title, stage, seats, hot, secret)
            select 'deal_' || i, scope, 1, createdAt, updatedAt, title, stage, i, hot, secret from deal, n
          `)
          expect(yield* Deal.list()).toHaveLength(1000)
          expect(yield* Deal.count()).toBe(1001)
          expect((yield* Deal.orderBy({ seats: 'desc' }).first()).seats).toBe(1001)
        }).pipe(as('ana'), Effect.provide(app), Effect.provide(migrated)),
      slow,
    )
  })
}

it('offers only what can work', () => {
  expectTypeOf<Filter>().not.toHaveProperty('secret')
  // @ts-expect-error text has no lowest value
  Deal.where({ title: { min: 'a' } })
  // @ts-expect-error a title is never empty
  Deal.where({ title: null })
  // @ts-expect-error an ID of another model
  Deal.where({ companyId: 'deal_1' })
  // @ts-expect-error private
  Deal.orderBy({ secret: 'asc' })
  expectTypeOf<Effect.Error<ReturnType<typeof Deal.list>>['_tag']>().toEqualTypeOf<
    'AccessDenied' | 'InvalidRecord'
  >()
  const query = Deal.where({ closes: { min: '2026-01-01' }, owner: null })
  expectTypeOf<Effect.Error<ReturnType<typeof query.first>>['_tag']>().toEqualTypeOf<
    'AccessDenied' | 'InvalidInput' | 'NotFound' | 'InvalidRecord'
  >()

  const { operations } = inspect(Deal)
  expect(operations['first']).toMatchObject({ grant: 'ListDeal', onRecord: false })
  expect(operations['first']?.filters).not.toContain('secret')
  expect(operations['first']?.failures.map(({ code }) => code)).toEqual([
    'AccessDenied',
    'InvalidInput',
    'NotFound',
    'InvalidRecord',
  ])
  expect(String(inspect(Company))).toContain(`count needs the grant ListCompany
  takes    where and orderBy on id, revision, createdAt, updatedAt, name
  fails    AccessDenied, InvalidInput`)
})
