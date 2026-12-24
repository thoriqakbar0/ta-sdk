import { AccessEvidence, publicError } from '@ta-sdk/core'
import {
  avg,
  belongsTo,
  count,
  createTables,
  Database,
  date,
  datetime,
  expose,
  inspect,
  integer,
  itself,
  max,
  min,
  model,
  models,
  number,
  oneOf,
  Operations,
  sum,
  text,
} from '@ta-sdk/db'
import { describe, expect, expectTypeOf, it } from '@effect/vitest'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import { as, databases, tagOf } from './databases.fixture.test.ts'

const Unit = model('Unit', {
  name: text.editable(),
  parent: belongsTo(itself).nullable().default(null).editable(),
})
const Deal = model('Deal', {
  title: text.default('deal').editable(),
  stage: oneOf('proposal', 'won').default('proposal').editable(),
  amount: integer.nullable().optional().editable(),
  rate: number.nullable().optional().editable(),
  closes: date.nullable().optional().editable(),
  seen: datetime.nullable().optional().editable(),
  unit: belongsTo(Unit).nullable().optional().editable(),
  secret: integer.default(7),
}).recoverable()
const list = [Unit, Deal]

/** How often access was checked, which is how many reads there were. */
let reads = 0
const all = list.flatMap(({ definition }) => definition.operations)
const evidence = Layer.succeed(AccessEvidence, {
  resolve: (headers) =>
    Effect.sync(() => {
      reads += 1
      const id = headers['x-actor'] ?? ''
      const missing: Record<string, string> = { lee: 'ListUnit', kim: 'ListDeal', max: 'RestoreDeal' }
      return {
        actor: { id, scope: id === 'ben' ? 'other' : 'team' },
        grants: new Set(all.filter((operation) => operation !== missing[id])),
      }
    }),
})
const app = models('Crm', list).pipe(Layer.provide(evidence))
const largest = Number.MAX_SAFE_INTEGER
const maxAggregates = 40

for (const [name, database] of databases) {
  const migrated = Layer.effectDiscard(Effect.orDie(createTables(list))).pipe(Layer.provideMerge(database))
  const run = <A, E>(body: Effect.Effect<A, E, any>) =>
    body.pipe(as('ana'), Effect.provide(app), Effect.provide(migrated)) as Effect.Effect<A, E>
  const slow = 60_000
  const add = (...amounts: ReadonlyArray<number | null>) =>
    Effect.forEach(amounts, (amount) => Deal.create({ amount }), { discard: true })

  describe(name, () => {
    it.live(
      'calculates every kind from one read, each with its own filter',
      () =>
        run(
          Effect.gen(function* () {
            const early = new Date('2026-01-01T00:00:00.001Z')
            const late = new Date('2026-02-01T00:00:00.002Z')
            yield* Deal.create({ amount: 10, rate: 0.5, closes: '2026-03-01', seen: late })
            yield* Deal.create({ amount: -4, rate: 0.25, closes: '2026-01-31', stage: 'won' })
            yield* Deal.create({ amount: 7, seen: early, stage: 'won' })
            yield* Deal.create({})
            yield* Deal.create({ amount: 1000 }).pipe(as('ben'))
            yield* Deal.delete(yield* Deal.create({ amount: 500 }))

            reads = 0
            const found = yield* Deal.aggregate({
              deals: count(),
              won: count({ where: { stage: 'won' } }),
              worth: sum('amount'),
              wonWorth: sum('amount', { where: { stage: 'won' } }),
              // The same one twice, and names that differ only in case.
              Worth: sum('amount', { where: { stage: 'won' } }),
              large: sum('amount', { where: { amount: { min: 7 }, stage: { oneOf: ['won', 'proposal'] } } }),
              rates: sum('rate'),
              average: avg('amount'),
              rate: avg('rate'),
              lowest: min('amount'),
              highest: max('rate'),
              first: min('closes'),
              last: max('closes'),
              seen: min('seen'),
              seenLast: max('seen'),
              revision: max('revision'),
              none: max('seen', { where: { stage: 'won', amount: -4 } }),
            })
            expect(reads).toBe(1)
            expect(found).toEqual({
              deals: 4,
              won: 2,
              worth: 13,
              wonWorth: 3,
              Worth: 3,
              large: 17,
              rates: 0.75,
              average: 13 / 3,
              rate: 0.375,
              lowest: -4,
              highest: 0.5,
              first: '2026-01-31',
              last: '2026-03-01',
              seen: early,
              seenLast: late,
              revision: 1,
              none: null,
            })
            // The query's own filter holds for all of them, and its order means nothing.
            const won = Deal.where({ stage: 'won' }).orderBy({ amount: 'desc' })
            expect(yield* won.aggregate({ worth: sum('amount'), open: count({ where: { stage: 'proposal' } }) })).toEqual({
              worth: 3,
              open: 0,
            })
            expect(yield* Deal.deleted.aggregate({ worth: sum('amount'), gone: count({ where: { deletedAt: { min: early } } }) })).toEqual({
              worth: 500,
              gone: 1,
            })
          }),
        ),
      slow,
    )

    it.live(
      'gives 0 for a sum of nothing, and null for the others',
      () =>
        run(
          Effect.gen(function* () {
            const asked = {
              count: count(),
              sum: sum('amount'),
              sumOfRates: sum('rate'),
              avg: avg('amount'),
              min: min('amount'),
              max: max('seen'),
            }
            const nothing = { count: 0, sum: 0, sumOfRates: 0, avg: null, min: null, max: null }
            expect(yield* Deal.aggregate(asked)).toEqual(nothing)
            yield* add(null, null)
            expect(yield* Deal.aggregate(asked)).toEqual({ ...nothing, count: 2 })
            expect(yield* Deal.where({ amount: { min: 1 } }).aggregate(asked)).toEqual(nothing)
          }),
        ),
      slow,
    )

    it.live(
      'gives an exact sum of whole numbers, or fails',
      () =>
        run(
          Effect.gen(function* () {
            const worth = { worth: sum('amount') }
            yield* add(largest - 1, 1)
            expect(yield* Deal.aggregate(worth)).toEqual({ worth: largest })
            yield* add(1)
            const failed = yield* Effect.flip(Deal.aggregate({ deals: count(), ...worth }))
            expect(failed).toMatchObject({ _tag: 'SumTooLarge', model: 'Deal', field: 'amount' })
            expect(publicError(failed)).toMatchObject({ code: 'SumTooLarge', detail: 'amount' })
            // Only the sum is too large. The rest can still be asked for.
            expect(yield* Deal.aggregate({ deals: count(), highest: max('amount') })).toEqual({ deals: 3, highest: largest - 1 })
            yield* add(-largest, -largest)
            expect(yield* Deal.aggregate(worth)).toEqual({ worth: -largest + 1 })
            yield* add(-1, -1)
            expect(yield* tagOf(Deal.aggregate(worth))).toBe('SumTooLarge')
          }),
        ),
      slow,
    )

    it.live(
      'stays exact where the database itself would run out of whole numbers',
      () =>
        run(
          Effect.gen(function* () {
            yield* add(largest)
            const { execute } = yield* Database
            const copy = (from: number, to: number, amount: number) =>
              execute(`with recursive n(i) as (select ${from} union all select i + 1 from n where i < ${to})
                insert into deal (id, scope, revision, createdAt, updatedAt, title, stage, amount, secret)
                select 'deal_' || i, scope, 1, createdAt, updatedAt, title, stage, ${amount}, 7
                from n, (select * from deal limit 1)`)
            // SQLite holds whole numbers up to 1024 times this one.
            yield* copy(2, 1500, largest)
            const asked = { worth: sum('amount') }
            expect(yield* tagOf(Deal.aggregate(asked))).toBe('SumTooLarge')
            expect((yield* Deal.aggregate({ average: avg('amount') })).average! / largest).toBeCloseTo(1, 12)
            yield* copy(1501, 3000, -largest)
            yield* add(5)
            expect(yield* Deal.aggregate(asked)).toEqual({ worth: 5 })
          }),
        ),
      slow,
    )

    it.live(
      'never takes a sum of decimals that ran out for an empty one',
      () =>
        run(
          Effect.gen(function* () {
            const rates = (...all: ReadonlyArray<number>) =>
              Effect.forEach(all, (rate) => Deal.create({ rate }), { discard: true })
            yield* rates(0.1, 0.2, -0.05)
            expect((yield* Deal.aggregate({ all: sum('rate') })).all).toBeCloseTo(0.25, 12)
            yield* rates(1e308, 1e308)
            expect(yield* Effect.flip(Deal.aggregate({ all: sum('rate') }))).toMatchObject({ _tag: 'SumTooLarge', field: 'rate' })
            expect(yield* tagOf(Deal.aggregate({ all: avg('rate') }))).toBe('SumTooLarge')
            yield* rates(-1e308, -1e308, -1e308, -1e308, -1e308)
            expect(yield* tagOf(Deal.aggregate({ all: sum('rate') }))).toBe('SumTooLarge')
          }),
        ),
      slow,
    )

    it.live(
      'needs the same grants as a list, also for a branch inside one aggregate',
      () =>
        run(
          Effect.gen(function* () {
            const top = yield* Unit.create({ name: 'Top' })
            const low = yield* Unit.create({ name: 'Low', parentId: top.id })
            const other = yield* Unit.create({ name: 'Other' })
            for (const [unit, amount] of [[top, 1], [low, 2], [other, 4]] as const) {
              yield* Deal.create({ amount, unitId: unit.id })
            }
            const under = { unitId: { within: top.id } }
            const inside = Deal.aggregate({ all: sum('amount'), under: sum('amount', { where: under }) })
            const outside = Deal.where(under).aggregate({ under: sum('amount') })
            expect(yield* inside).toEqual({ all: 7, under: 3 })
            expect(yield* outside).toEqual({ under: 3 })
            for (const query of [inside, outside]) {
              expect(yield* Effect.flip(query.pipe(as('lee')))).toMatchObject({ _tag: 'AccessDenied', operation: 'ListUnit' })
              expect(yield* Effect.flip(query.pipe(as('kim')))).toMatchObject({ _tag: 'AccessDenied', operation: 'ListDeal' })
            }
            expect(yield* Deal.aggregate({ all: count() }).pipe(as('lee'))).toEqual({ all: 3 })
            expect(yield* Effect.flip(Deal.deleted.aggregate({ all: count() }).pipe(as('max')))).toMatchObject({
              operation: 'RestoreDeal',
            })
            // Another workspace sees nothing, and learns nothing about this tree.
            expect(yield* inside.pipe(as('ben'))).toEqual({ all: 0, under: 0 })
          }),
        ),
      slow,
    )

    it.live(
      'refuses what callers may not ask, and too much at once',
      () =>
        run(
          Effect.gen(function* () {
            yield* add(3)
            const many = (length: number, one: object = count()) =>
              Object.fromEntries(Array.from({ length }, (_, index) => [`a${index}`, one]))
            const bad: ReadonlyArray<readonly [unknown, string]> = [
              [{}, '1 to 40 aggregates'],
              [many(maxAggregates + 1), '1 to 40 aggregates'],
              [null, 'Expected'],
              [{ a: null }, 'a: '],
              [{ a: sum('secret') }, 'a.field: '],
              [{ a: max('scope') }, 'a.field: '],
              [{ a: sum('amuont') }, 'a.field: '],
              [{ a: sum('title') }, 'a.field: '],
              [{ a: min('title') }, 'a.field: '],
              [{ a: sum('seen') }, 'a.field: Expected a field that sum takes: revision, amount, rate'],
              [{ a: { kind: 'sum' } }, 'a.field: '],
              [{ a: { kind: 'count', field: 'amount' } }, 'a.field: count takes no field'],
              [{ a: { kind: 'median', field: 'amount' } }, 'a.kind: '],
              [{ a: { ...count(), limit: 3 } }, 'a.limit: Not accepted here'],
              [{ a: count({ where: { secret: 7 } }) }, 'a.where.secret: Not accepted here'],
              [{ a: count({ where: undefined as never }) }, 'a.where: '],
              [{ a: count({ where: { amount: '3' } }) }, 'a.where.amount'],
              [{ ['__proto__']: count(), a: count() }, '__proto__'],
              [many(31, count({ where: { amount: { min: 1, max: 2, not: 3 } } })), 'These filters together hold 93 values'],
              // Empty fields take no value, but the statement still grows with each condition.
              [
                many(maxAggregates, count({ where: { amount: null, rate: null, seen: null } })),
                'These filters together have 120 conditions, more than the 100 allowed.',
              ],
            ]
            for (const [asked, issue] of bad) {
              expect(yield* Effect.flip(Deal.aggregate(asked as {})), JSON.stringify(asked)).toMatchObject({
                _tag: 'InvalidInput',
                issue: expect.stringContaining(issue),
              })
            }
            expect(yield* tagOf(Deal.where({ secret: 7 } as {}).aggregate({ a: count() }))).toBe('InvalidInput')

            // As much as one call may ask, which every database still runs.
            const range = { amount: { min: 1, max: 9 } }
            const full = Object.fromEntries(
              Array.from({ length: maxAggregates }, (_, index) => [`a${index}`, sum('amount', { where: range })]),
            )
            const ten = Array.from({ length: 10 }, (_, index) => index)
            const query = Deal.where({ rate: { oneOf: [...ten.slice(1), null] } })
            expect(Object.values(yield* query.aggregate(full))).toEqual(Array(maxAggregates).fill(3))
            // Fifty conditions is the most for one filter, and each aggregate has its own fifty.
            const deep = ten.slice(0, 5).flatMap(() => ten).reduce((query) => query.where({ rate: null }), Deal.where({}))
            const wide = { stage: { not: 'won' }, amount: { min: 1, max: 9, not: 4 }, seen: null, closes: null, unitId: null } as const
            expect(yield* deep.aggregate({ a: sum('amount', { where: wide }), b: avg('rate', { where: wide }) })).toEqual({ a: 3, b: null })
          }),
        ),
      slow,
    )

    it.live(
      'takes the same as plain data when an app exposes it',
      () =>
        run(
          Effect.gen(function* () {
            const top = yield* Unit.create({ name: 'Top' })
            const seen = new Date('2026-01-01T10:00:00.000Z')
            yield* Deal.create({ amount: 5, stage: 'won', unitId: top.id, seen })
            yield* add(2)
            const [tool] = expose(Deal, ['aggregate'])
            // Through JSON, as every caller sends it.
            const ask = (text: string) => tool!.run(JSON.parse(text))
            const found = yield* ask(`{ "where": { "amount": { "min": 1 } }, "aggregates": {
              "won": { "kind": "sum", "field": "amount", "where": { "stage": "won" } },
              "all": { "kind": "count" },
              "seen": { "kind": "max", "field": "seen", "where": { "seen": { "min": "2026-01-01T10:00:00Z" } } },
              "constructor": { "kind": "avg", "field": "rate" }
            } }`)
            expect(Object.entries(found)).toEqual([['won', 5], ['all', 2], ['seen', seen], ['constructor', null]])
            const bad: ReadonlyArray<readonly [string, string]> = [
              ['{}', 'aggregates: '],
              ['{ "aggregates": {} }', 'Expected 1 to 40 aggregates'],
              ['{ "aggregates": { "__proto__": { "kind": "count" }, "a": { "kind": "count" } } }', '__proto__'],
              ['{ "aggregates": { "a": { "kind": "sum", "field": "secret" } } }', 'aggregates.a.field: '],
              ['{ "aggregates": { "a": { "kind": "sum", "field": "title" } } }', 'aggregates.a.field: '],
              ['{ "aggregates": { "a": { "kind": "sum", "field": "closes" } } }', 'a.field: Expected a field that sum takes'],
              ['{ "aggregates": { "a": { "kind": "count", "where": { "secret": 7 } } } }', 'aggregates.a.where.secret: '],
              ['{ "aggregates": { "a": { "kind": "count", "where": { "seen": "May 6" } } } }', 'aggregates.a.where.seen: '],
              ['{ "orderBy": {}, "aggregates": { "a": { "kind": "count" } } }', 'orderBy: Not accepted here'],
            ]
            for (const [text, issue] of bad) {
              const failed = yield* Effect.flip(ask(text))
              expect(failed, text).toMatchObject({ _tag: 'InvalidInput', issue: expect.stringContaining(issue) })
            }
            const branch = `{ "aggregates": { "a": { "kind": "count", "where": { "unitId": { "within": "${top.id}" } } } } }`
            expect(yield* ask(branch)).toEqual({ a: 1 })
            expect(yield* Effect.flip(ask(branch).pipe(as('lee')))).toMatchObject({ operation: 'ListUnit' })
            expect(yield* Effect.flip(ask(branch).pipe(as('kim')))).toMatchObject({ operation: 'ListDeal' })
          }),
        ),
      slow,
    )

    it.live(
      'keeps any name, and what was asked when it was asked',
      () =>
        run(
          Effect.gen(function* () {
            yield* add(3, 4)
            const found = yield* Deal.aggregate({ constructor: sum('amount'), toString: count(), 'in "progress"; --': count() })
            expect(Object.entries(found)).toEqual([['constructor', 7], ['toString', 2], ['in "progress"; --', 2]])
            const where = { amount: { min: 4 } }
            const later = Deal.aggregate({ worth: sum('amount', { where }) })
            where.amount.min = 0
            expect(yield* later).toEqual({ worth: 4 })

            // Whoever calls the operation without `aggregate` gets the same refusals.
            const { call } = yield* Operations
            const known = { read: 'aggregate', where: [], orderBy: [], page: {} }
            const one = { kind: 'sum', field: 'amount', where: [] }
            expect(yield* call('ListDeal', { ...known, aggregates: [one] })).toEqual({ values: [7] })
            for (const aggregates of [
              [],
              [{ ...one, field: 'secret' }],
              [{ ...one, field: 'title' }],
              [{ ...one, where: [['secret', 7]] }],
              Array.from({ length: maxAggregates + 1 }, () => one),
            ]) {
              expect((yield* Effect.exit(call('ListDeal', { ...known, aggregates })))._tag).toBe('Failure')
            }
            const refused = yield* Effect.flip(call('ListDeal', known))
            expect(refused).toMatchObject({ _tag: 'InvalidInput', issue: 'Expected 1 to 40 aggregates' })
          }),
        ),
      slow,
    )
  })
}

it('tells agents what they may ask, and names nothing private', () => {
  const [tool] = expose(Deal, ['aggregate'])
  expect(tool).toMatchObject({
    name: 'AggregateDeal',
    kind: 'read',
    outline: { model: 'Deal', key: 'aggregate', fields: { amount: { type: 'integer' }, rate: { type: 'number' } } },
    input: {
      required: ['aggregates'],
      additionalProperties: false,
      properties: {
        aggregates: {
          minProperties: 1,
          maxProperties: maxAggregates,
          additionalProperties: {
            required: ['kind'],
            properties: { field: { enum: ['revision', 'createdAt', 'updatedAt', 'amount', 'rate', 'closes', 'seen'] } },
          },
        },
      },
    },
  })
  expect(tool!.description).toContain('`sum` and `avg` take revision, amount, rate.')
  expect(tool!.description).toContain('also needs the grant ListUnit')
  expect(tool!.failures.map(({ code }) => code)).toEqual(['AccessDenied', 'InvalidInput', 'SumTooLarge'])
  expect(JSON.stringify(tool)).not.toContain('secret')

  const { aggregate, 'deleted.aggregate': gone, count: counted } = inspect(Deal).operations
  expect(aggregate).toMatchObject({
    grant: 'ListDeal',
    withinNeeds: { unitId: 'ListUnit' },
    aggregates: { sum: ['revision', 'amount', 'rate'] },
  })
  expect(gone!.grant).toBe('RestoreDeal')
  expect(gone!.aggregates!.max).toContain('deletedAt')
  expect(counted!.failures.map(({ code }) => code)).not.toContain('SumTooLarge')
})

it('says in its types what may be asked, and what comes back', () => {
  const asked = () =>
    Deal.where({ stage: 'won' }).aggregate({
      deals: count(),
      worth: sum('amount', { where: { stage: 'won', amount: { min: 1 } } }),
      average: avg('rate'),
      first: min('closes'),
      seen: max('seen'),
      made: min('createdAt'),
    })
  expectTypeOf<Effect.Success<ReturnType<typeof asked>>>().toEqualTypeOf<{
    readonly deals: number
    readonly worth: number
    readonly average: number | null
    readonly first: string | null
    readonly seen: Date | null
    readonly made: Date | null
  }>()
  expectTypeOf<Effect.Error<ReturnType<typeof asked>>['_tag']>().toEqualTypeOf<
    'AccessDenied' | 'InvalidInput' | 'SumTooLarge'
  >()
  const stages = ['proposal', 'won'] as const
  const byStage = () =>
    Deal.aggregate(Object.fromEntries(stages.map((stage) => [stage, sum('amount', { where: { stage } })])))
  expectTypeOf<Effect.Success<ReturnType<typeof byStage>>>().toEqualTypeOf<{ readonly [name: string]: number }>()

  // @ts-expect-error private
  Deal.aggregate({ a: sum('secret') })
  // @ts-expect-error text has no sum
  Deal.aggregate({ a: sum('title') })
  // @ts-expect-error a date has no average
  Deal.aggregate({ a: avg('closes') })
  // @ts-expect-error text has no lowest value
  Deal.aggregate({ a: min('title') })
  // @ts-expect-error private
  Deal.aggregate({ a: count({ where: { secret: 7 } }) })
  // @ts-expect-error private, beside one that is fine
  Deal.aggregate({ a: count({ where: { stage: 'won', secret: 7 } }) })
  // @ts-expect-error a misspelled test, as in `where`
  Deal.aggregate({ a: count({ where: { amount: { min: 1, mox: 3 } } }) })
  // @ts-expect-error a misspelled option
  Deal.aggregate({ a: sum('amount', { whre: {} }) })
  // Values and tests of every kind still fit, also from a filter kept on its own.
  const kept: Parameters<typeof Deal.where>[0] = { seen: { min: new Date(0) } }
  Deal.aggregate({
    a: count({ where: kept }),
    b: count({ where: { seen: new Date(0), closes: null, stage: { oneOf: ['won'] }, unitId: { within: 'unit_1' } } }),
  })
  // @ts-expect-error no such stage
  Deal.aggregate({ a: count({ where: { stage: 'wno' } }) })
})
