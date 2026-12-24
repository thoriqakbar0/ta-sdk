import { AccessEvidence } from '@ta-sdk/core'
import {
  belongsTo,
  count,
  createTables,
  Database,
  date,
  email,
  expose,
  integer,
  model,
  models,
  oneOf,
  sum,
  text,
  url,
} from '@ta-sdk/db'
import { describe, expect, it } from '@effect/vitest'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import * as Stream from 'effect/Stream'
import { as, databases, tagOf } from './databases.fixture.test.ts'

const Company = model('Company', { name: text.editable() })
const Deal = model('Deal', {
  title: text.max(5000).editable(),
  owner: text.nullable().default(null).editable(),
  nick: text.optional().editable(),
  contact: email.nullable().default(null).editable(),
  site: url.nullable().default(null).editable(),
  stage: oneOf('open', 'won').default('open').editable(),
  closes: date.nullable().default(null).editable(),
  amount: integer.default(1).editable(),
  company: belongsTo(Company).nullable().default(null).editable(),
  secret: text.default('hidden'),
}).recoverable()
const list = [Company, Deal]
type Filter = Parameters<typeof Deal.where>[0]

const evidence = Layer.succeed(AccessEvidence, {
  resolve: (headers) => {
    const [id = '', workspace = 'one'] = (headers['x-actor'] ?? '').split('@')
    const all = list.flatMap(({ definition }) => definition.operations)
    const grants = id === 'finder' ? ['FindDeal'] : all
    return Effect.succeed({ actor: { id, workspaceId: workspace }, grants: new Set(grants) })
  },
})
const app = models('Crm', list).pipe(Layer.provide(evidence))
const slow = 60_000

for (const [name, database] of databases) {
  const migrated = Layer.effectDiscard(Effect.orDie(createTables(list))).pipe(Layer.provideMerge(database))
  const run = <A, E>(body: Effect.Effect<A, E, any>) =>
    body.pipe(as('ana'), Effect.provide(app), Effect.provide(migrated)) as Effect.Effect<A, E>
  const titles = (where: Filter) => Effect.map(Deal.where(where).list(), (found) => found.map(({ title }) => title))

  describe(name, () => {
    it.live(
      'takes the text as it is, and only A to Z in either case',
      () =>
        run(
          Effect.gen(function* () {
            const long = `${'x'.repeat(2000)}${'Ab'.repeat(50)}${'y'.repeat(2000)}`
            const all = [
              'New WEBSITE', '100% sure', '1000 sure', 'a_b', 'aXb', 'back\\slash', "o'k \"so\"", 'É', 'é', 'e\u0301',
              '👍🏽 yes', '  led', 'a\0b', 'İstanbul', long,
            ]
            for (const title of all) yield* Deal.create({ title })
            const cases: ReadonlyArray<readonly [string, ReadonlyArray<string>]> = [
              ['website', ['New WEBSITE']],
              ['WeBsItE', ['New WEBSITE']],
              ['100%', ['100% sure']],
              ['%', ['100% sure']],
              ['a_B', ['a_b']],
              ['\\', ['back\\slash']],
              ["'", ["o'k \"so\""]],
              ['"SO"', ["o'k \"so\""]],
              ['É', ['É']],
              ['é', ['é']],
              ['👍', ['👍🏽 yes']],
              ['👎', []],
              // A joined accent is a character of its own.
              ['e\u0301', ['e\u0301']],
              ['İ', ['İstanbul']],
              ['  ', ['  led']],
              [' led', ['  led']],
              ['led ', []],
              ['\0B', ['a\0b']],
              ['aB'.repeat(50), [long]],
              ['b'.repeat(100), []],
            ]
            for (const [contains, found] of cases) {
              expect(yield* titles({ title: { contains } }), JSON.stringify(contains)).toEqual(found)
            }
          }),
        ),
      slow,
    )

    it.live(
      'joins with other conditions, and works in every read',
      () =>
        run(
          Effect.gen(function* () {
            const acme = yield* Company.create({ name: 'Acme' })
            const a = yield* Deal.create({ title: 'Site one', owner: 'Ana', amount: 5, companyId: acme.id })
            const b = yield* Deal.create({ title: 'site two', nick: 'Bo', contact: 'Bo@Example.com', amount: 7 })
            yield* Deal.create({ title: 'other', stage: 'won', amount: 100 })
            yield* Deal.create({ title: 'site of ben' }).pipe(as('ben@two'))
            const query = Deal.where({ title: { contains: 'SITE' } })

            expect(yield* query.list()).toEqual([a, b])
            expect(yield* query.first()).toEqual(a)
            expect([yield* query.count(), yield* query.exists()]).toEqual([2, true])
            expect(Array.from(yield* Stream.runCollect(query.stream()))).toEqual([a, b])
            const page = yield* query.paginate({ limit: 1 })
            expect(page).toMatchObject({ items: [a], hasMore: true })
            expect(yield* query.paginate({ limit: 1, after: page.nextCursor! })).toMatchObject({ items: [b], hasMore: false })
            const another = Deal.where({ title: { contains: 'sit' } }).paginate({ limit: 1, after: page.nextCursor! })
            expect(yield* tagOf(another)).toBe('InvalidInput')
            expect(
              yield* query.aggregate({
                all: sum('amount'),
                two: count({ where: { title: { contains: 'Two' } } }),
                none: count({ where: { title: { contains: 'other' } } }),
              }),
            ).toEqual({ all: 12, two: 1, none: 0 })
            const [company] = yield* Company.with({ deals: query }).list()
            expect(company?.deals.items).toEqual([a])

            expect(yield* titles({ title: { contains: 'site', not: 'Site one' } })).toEqual(['site two'])
            expect(yield* titles({ title: { contains: 'site', oneOf: ['other', 'Site one'] } })).toEqual(['Site one'])
            expect(yield* titles({ title: { contains: 'site' }, amount: { min: 6 } })).toEqual(['site two'])
            expect(yield* query.where({ title: { contains: 'one' } }).count()).toBe(1)
            expect(yield* titles({ contact: { contains: '@example' } })).toEqual(['site two'])
            // An empty field never matches, whether it is null or missing.
            expect(yield* titles({ owner: { contains: 'a' } })).toEqual(['Site one'])
            expect(yield* titles({ nick: { contains: 'b' } })).toEqual(['site two'])
            expect(yield* titles({ owner: { contains: 'null' } })).toEqual([])

            const gone = yield* Deal.delete(a).pipe(Effect.andThen(Deal.deleted.where({ title: { contains: 'ONE' } }).list()))
            expect(gone.map(({ id }) => id)).toEqual([a.id])
            expect(yield* query.count()).toBe(1)
            expect(yield* query.count().pipe(as('ben@two'))).toBe(1)
            expect(yield* query.count().pipe(as('eve@three'))).toBe(0)
          }),
        ),
      slow,
    )

    it.live(
      'refuses what it cannot look for, from code and from callers',
      () =>
        run(
          Effect.gen(function* () {
            yield* Deal.create({ title: 'site' })
            const [counted, listed, deleted, added] = expose(Deal, ['count', 'list', 'listDeleted', 'aggregate'])
            expect(yield* counted!.run({ where: { title: { contains: 'IT' } } })).toEqual({ count: 1 })
            expect(yield* listed!.run({ where: { title: { contains: 'IT' } } })).toMatchObject({ items: [{ title: 'site' }] })
            expect(yield* deleted!.run({ where: { title: { contains: 'IT' } } })).toMatchObject({ items: [] })
            const aggregates = { found: { kind: 'count', where: { title: { contains: 'IT' } } } } as const
            expect(yield* added!.run({ aggregates })).toEqual({ found: 1 })

            const bad: ReadonlyArray<object> = [
              { title: { contains: '' } },
              { title: { contains: 'x'.repeat(101) } },
              { title: { contains: '👍'.repeat(101) } },
              { title: { contains: null } },
              { title: { contains: undefined } },
              { title: { contains: 1 } },
              { title: { contains: ['site'] } },
              { title: { contains: '\ud83d' } },
              { title: { contains: 'site', like: 'x' } },
              { secret: { contains: 'hid' } },
              { scope: { contains: 'one' } },
              { id: { contains: 'deal' } },
              { companyId: { contains: 'company' } },
              { site: { contains: 'http' } },
              { stage: { contains: 'op' } },
              { closes: { contains: '2026' } },
              { amount: { contains: '1' } },
              { createdAt: { contains: '2026' } },
            ]
            for (const where of bad) {
              expect(yield* tagOf(Deal.where(where as Filter).count()), JSON.stringify(where)).toBe('InvalidInput')
              expect(yield* Effect.flip(counted!.run({ where })), JSON.stringify(where)).toMatchObject({ _tag: 'InvalidInput' })
            }
            expect(yield* Deal.where({ title: { contains: '👍'.repeat(100) } }).count()).toBe(0)
            const empty = yield* Effect.flip(Deal.where({ title: { contains: '' } }).count())
            expect(empty).toMatchObject({ issue: expect.stringContaining('title') })
            const denied = yield* Effect.flip(Deal.where({ title: { contains: 'x' } }).count().pipe(as('finder')))
            expect(denied).toMatchObject({ _tag: 'AccessDenied', operation: 'ListDeal' })

            // Each counts as one condition with one value.
            const chained = (length: number) =>
              Array.from({ length }).reduce<ReturnType<typeof Deal.where>>(
                (query) => query.where({ title: { contains: 's' } }),
                Deal.where({}),
              )
            expect(yield* chained(50).count()).toBe(1)
            expect(yield* Effect.flip(chained(51).count())).toMatchObject({ issue: expect.stringContaining('51 conditions') })
          }),
        ),
      slow,
    )

    it.live(
      'reads past what a list returns',
      () =>
        run(
          Effect.gen(function* () {
            yield* Deal.create({ title: 'deal' })
            const { execute } = yield* Database
            yield* execute(`
              with recursive n(i) as (select 2 union all select i + 1 from n where i < 5001)
              insert into deal (id, scope, revision, createdAt, updatedAt, title, stage, amount, secret)
              select 'deal_' || i, scope, 1, createdAt, updatedAt, 'Deal ' || i || ' for Website', stage, i, secret from deal, n
            `)
            expect(yield* titles({ title: { contains: 'deal 4999 ' } })).toEqual(['Deal 4999 for Website'])
            expect(yield* Deal.where({ title: { contains: 'website' } }).count()).toBe(5000)
          }),
        ),
      slow,
    )
  })
}

it('is offered only for text that callers can read', () => {
  Deal.where({ title: { contains: 'a' }, contact: { contains: 'a' }, owner: { contains: 'a' }, nick: { contains: 'a' } })
  Deal.deleted.where({ title: { contains: 'a' } })
  Deal.aggregate({ all: count({ where: { title: { contains: 'a' } } }) })
  // @ts-expect-error private
  Deal.where({ secret: { contains: 'a' } })
  // @ts-expect-error an ID
  Deal.where({ id: { contains: 'a' } })
  // @ts-expect-error a link
  Deal.where({ companyId: { contains: 'a' } })
  // @ts-expect-error a web address
  Deal.where({ site: { contains: 'a' } })
  // @ts-expect-error a choice
  Deal.where({ stage: { contains: 'a' } })
  // @ts-expect-error a date
  Deal.where({ closes: { contains: 'a' } })
  // @ts-expect-error a number
  Deal.where({ amount: { contains: 'a' } })
  // @ts-expect-error looks for text, never for an empty field
  Deal.where({ owner: { contains: null } })
  // @ts-expect-error a number
  Deal.aggregate({ all: count({ where: { amount: { contains: 'a' } } }) })

  const [listed] = expose(Deal, ['list'])
  expect(listed!.description).toContain('`contains` finds a text of 1 to 100 characters anywhere in title, owner, nick, contact.')
  const where = (listed!.input['properties'] as any).where.properties
  expect(JSON.stringify(where.title)).toContain('"contains":{"type":"string"')
  expect(JSON.stringify(where.stage)).not.toContain('contains')
  const Plain = model('Plain', { amount: integer.editable() })
  expect(expose(Plain, ['list'])[0]!.description).not.toContain('contains')
})
