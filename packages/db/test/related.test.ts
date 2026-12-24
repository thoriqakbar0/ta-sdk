import { AccessEvidence } from '@ta-sdk/core'
import { belongsTo, createTables, Database, type Id, integer, model, models, type Page, text } from '@ta-sdk/db'
import { describe, expect, expectTypeOf, it } from '@effect/vitest'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import * as Stream from 'effect/Stream'
import { as, databases, tagOf } from './databases.fixture.test.ts'

const Company = model('Company', { name: text.editable() }).actions({ rename: { set: ['name'] } })
const Person = model('Person', { name: text.editable(), secret: text.default('hidden') })
const Deal = model('Deal', {
  title: text.editable(),
  amount: integer.default(0).editable(),
  company: belongsTo(Company).editable(),
  buyer: belongsTo(Person).nullable().optional().editable(),
  seller: belongsTo(Person).optional().editable(),
  scout: belongsTo(Person).optional(),
}).actions({ raise: { set: ({ amount }) => ({ amount: amount + 1 }) } })
// `Place` could be mistaken for the row number that loading adds.
const Note = model('Note', { body: text.editable(), Place: integer.default(42).editable(), deal: belongsTo(Deal).editable() })
const Tag = model('Tag', { label: text.editable(), note: belongsTo(Note).editable() })
const list = [Company, Person, Deal, Note, Tag]

/** How many reads were checked for access, which is how many reads there were. */
let reads = 0
const evidence = Layer.succeed(AccessEvidence, {
  resolve: (headers) =>
    Effect.sync(() => {
      reads += 1
      const id = headers['x-actor'] ?? ''
      const all = list.flatMap(({ definition }) => definition.operations)
      const grants = id === 'lee' ? ['ListCompany', 'FindCompany'] : all
      return { actor: { id, scope: id === 'ben' ? 'other' : 'team' }, grants: new Set(grants) }
    }),
})
const app = models('Crm', list).pipe(Layer.provide(evidence))
const titles = (page: Page<{ readonly title: string }>) => page.items.map(({ title }) => title).join(' ')

for (const [name, database] of databases) {
  const migrated = Layer.effectDiscard(Effect.orDie(createTables(list))).pipe(
    Layer.provideMerge(database),
  )
  const slow = 60_000

  describe(name, () => {
    it.live(
      'loads both ways, a page for each record, with one read for each relationship',
      () =>
        Effect.gen(function* () {
          const acme = yield* Company.create({ name: 'Acme' })
          const bolt = yield* Company.create({ name: 'Bolt' })
          const none = yield* Company.create({ name: 'None' })
          const sam = yield* Person.create({ name: 'Sam' })
          for (let amount = 1; amount <= 6; amount += 1) {
            const buyer = amount === 6 ? { buyerId: sam.id } : {}
            yield* Deal.create({ title: `a${amount}`, amount, companyId: acme.id, ...buyer })
            if (amount < 6) yield* Deal.create({ title: `b${amount}`, amount, companyId: bolt.id })
          }

          reads = 0
          const companies = yield* Company.with({ deals: Deal }).list()
          expect(reads).toBe(2)
          expect(companies.map(({ name }) => name)).toEqual(['Acme', 'Bolt', 'None'])
          expect(companies.map(({ deals }) => titles(deals))).toEqual(['a1 a2 a3 a4 a5', 'b1 b2 b3 b4 b5', ''])
          expect(companies.map(({ deals }) => deals.hasMore)).toEqual([true, false, false])
          expect(companies.map(({ deals }) => deals.nextCursor === null)).toEqual([false, true, true])
          expect(companies[2]).toEqual({ ...none, deals: { items: [], hasMore: false, nextCursor: null } })

          // The cursor reads on in the same query written out.
          const after = companies[0]!.deals.nextCursor!
          expect(titles(yield* Deal.where({ companyId: acme.id }).paginate({ after }))).toBe('a6')
          expect(yield* tagOf(Deal.where({ companyId: bolt.id }).paginate({ after }))).toBe('InvalidInput')

          const big = Deal.where({ amount: { min: 3 } }).orderBy({ amount: 'desc' })
          const top = yield* Company.with({ top: big, all: Deal }, { limit: 2 }).orderBy({ name: 'desc' }).paginate()
          expect(top.items.map((company) => [company.name, titles(company.top), titles(company.all)])).toEqual([
            ['None', '', ''],
            ['Bolt', 'b5 b4', 'b1 b2'],
            ['Acme', 'a6 a5', 'a1 a2'],
          ])
          const more = yield* big.where({ companyId: acme.id }).paginate({ after: top.items[2]!.top.nextCursor! })
          expect(titles(more)).toBe('a4 a3')

          reads = 0
          const deals = yield* Deal.with({ company: Company, buyer: Person }).orderBy({ amount: 'desc' }).list()
          expect(reads).toBe(3)
          expect(deals).toHaveLength(11)
          expect(deals[0]).toMatchObject({ title: 'a6', company: acme, buyer: sam, buyerId: sam.id })
          expect(deals[1]?.buyer).toBeNull()
          expect(JSON.stringify(deals)).not.toContain('hidden')
          for (const deal of deals) expect(deal.company.id).toBe(deal.companyId)

          // Loaded records carry their actions, and so does the one that holds them.
          expect(yield* deals[0]!.company.rename({ name: 'Acme Ltd' })).toMatchObject({ name: 'Acme Ltd' })
          expect(yield* deals[0]!.raise()).toMatchObject({ amount: 7 })
          expect(yield* Deal.update(deals[1]!, { title: 'new' })).toMatchObject({ title: 'new' })
        }).pipe(as('ana'), Effect.provide(app), Effect.provide(migrated)),
      slow,
    )

    it.live(
      'loads through several models, and wherever a query ends',
      () =>
        Effect.gen(function* () {
          const acme = yield* Company.create({ name: 'Acme' })
          const [sam, kim] = [yield* Person.create({ name: 'Sam' }), yield* Person.create({ name: 'Kim' })]
          const deal = yield* Deal.create({ title: 'x', companyId: acme.id, buyerId: sam.id, sellerId: kim.id })
          yield* Note.create({ body: 'hi', dealId: deal.id })
          const query = Company.with({ deals: Deal.with({ notes: Note, seller: Person }) })
          const expected = {
            ...acme,
            deals: { items: [{ title: 'x', seller: kim, notes: { items: [{ body: 'hi', Place: 42 }] } }] },
          }
          expect(yield* query.find(acme.id)).toMatchObject(expected)
          expect(yield* query.first()).toMatchObject(expected)
          expect((yield* query.paginate({ page: 1 })).items).toMatchObject([expected])
          expect(Array.from(yield* Stream.runCollect(query.stream()))).toMatchObject([expected])
          expect([yield* query.count(), yield* query.exists()]).toEqual([1, true])

          const people = yield* Person.with({ bought: Deal.by('buyer'), sold: Deal.by('seller') }).list()
          expect(people.map(({ bought, sold }) => [titles(bought), titles(sold)])).toEqual([['x', ''], ['', 'x']])
          // A related query that leaves the record out gives nothing in its place.
          const other = yield* Deal.with({ company: Company.where({ name: 'Bolt' }) }).first()
          expect(other.company).toBeNull()
          expect(yield* tagOf(query.where({ name: 'Bolt' }).find(acme.id))).toBe('NotFound')
        }).pipe(as('ana'), Effect.provide(app), Effect.provide(migrated)),
      slow,
    )

    it.live(
      'checks access to each model, keeps to the scope, and refuses too much',
      () =>
        Effect.gen(function* () {
          const acme = yield* Company.create({ name: 'Acme' })
          yield* Deal.create({ title: 'x', companyId: acme.id })
          const denied = { _tag: 'AccessDenied', operation: 'ListDeal' }
          const query = Company.with({ deals: Deal })
          expect(yield* Effect.flip(query.list().pipe(as('lee')))).toMatchObject(denied)
          expect(yield* Effect.flip(query.find(acme.id).pipe(as('lee')))).toMatchObject(denied)
          expect(yield* Company.list().pipe(as('lee'))).toEqual([acme])
          expect(yield* query.list().pipe(as('ben'))).toEqual([])
          expect(yield* tagOf(query.find(acme.id).pipe(as('ben')))).toBe('NotFound')
          // Also while nothing is there to load.
          expect(yield* Deal.where({ title: 'none' }).with({ notes: Note }).list()).toEqual([])
          expect(yield* tagOf(Company.where({ name: 'none' }).with({ deals: Deal }).list().pipe(as('lee')))).toBe('AccessDenied')

          const wide = Company.with({ deals: Deal.with({ notes: Note }, { limit: 50 }) }, { limit: 50 })
          expect(yield* wide.paginate({ limit: 15 })).toMatchObject({ hasMore: false })
          reads = 0
          expect(yield* Effect.flip(wide.paginate({ limit: 16 }))).toMatchObject({
            _tag: 'InvalidInput',
            issue: expect.stringContaining('This could load 40816 records'),
          })
          const notes = Note.with({ tags: Tag }, { limit: 50 })
          const widest = Company.with({ deals: Deal.with({ notes }, { limit: 50 }) }, { limit: 50 })
          expect(yield* tagOf(widest.first())).toBe('InvalidInput')
          expect(yield* tagOf(widest.find(acme.id))).toBe('InvalidInput')
          expect(reads).toBe(0)
          expect(yield* tagOf(Company.with({ deals: Deal.where({ title: 1 } as {}) }).list())).toBe('InvalidInput')
        }).pipe(as('ana'), Effect.provide(app), Effect.provide(migrated)),
      slow,
    )

    it.live(
      'loads for a thousand records at once',
      () =>
        Effect.gen(function* () {
          const acme = yield* Company.create({ name: 'Acme' })
          yield* Deal.create({ title: 'x', companyId: acme.id })
          const { execute } = yield* Database
          const numbers = 'with recursive n(i) as (select 2 union all select i + 1 from n where i < 1000)'
          yield* execute(`${numbers} insert into company (id, scope, revision, createdAt, updatedAt, name)
            select 'company_' || i, scope, 1, createdAt, updatedAt, name from company, n`)
          yield* execute(`${numbers} insert into deal (id, scope, revision, createdAt, updatedAt, title, amount, companyId)
            select 'deal_' || i, scope, 1, createdAt, updatedAt, 'd' || i, i, 'company_' || i from deal, n`)
          const companies = yield* Company.with({ deals: Deal }).list()
          expect(companies).toHaveLength(1000)
          for (const { id, deals } of companies) expect(deals.items.map((deal) => deal.companyId)).toEqual([id])
        }).pipe(as('ana'), Effect.provide(app), Effect.provide(migrated)),
      slow,
    )
  })
}

it('knows what a record holds, and refuses a relationship that is not there', () => {
  const query = Deal.with({ company: Company.with({ deals: Deal }), buyer: Person, seller: Person })
  type Loaded = Effect.Success<ReturnType<typeof query.first>>
  expectTypeOf<Loaded['company']['id']>().toEqualTypeOf<Id<typeof Company>>()
  expectTypeOf<Loaded['company']['deals']['items'][number]['title']>().toEqualTypeOf<string>()
  expectTypeOf<null>().toExtend<Loaded['buyer']>()
  expectTypeOf<null>().toExtend<Loaded['seller']>()
  expectTypeOf<null>().not.toExtend<Loaded['company']>()
  const narrowed = Deal.with({ company: Company.where({ name: 'x' }) })
  expectTypeOf<null>().toExtend<Effect.Success<ReturnType<typeof narrowed.first>>['company']>()

  // @ts-expect-error two links lead to a person
  expect(() => Person.with({ deals: Deal })).toThrow("Add by('buyer') or by('seller').")
  // @ts-expect-error no link either way
  expect(() => Person.with({ companies: Company })).toThrow('Company has no readable link to Person')
  // @ts-expect-error the link is private
  expect(() => Deal.with({ scout: Person })).toThrow('scout is private')
  // @ts-expect-error private, from the other side
  expect(() => Person.with({ scouted: Deal.by('scout') })).toThrow('no readable link')
  // @ts-expect-error a company is not a person
  expect(() => Deal.with({ company: Person })).toThrow('points to another model')
  // @ts-expect-error a field already has that name
  expect(() => Company.with({ name: Deal })).toThrow('name already means something else')
  // @ts-expect-error loaded already
  expect(() => Company.with({ deals: Deal }).with({ deals: Deal })).toThrow('already means')
  // @ts-expect-error no such link
  expect(() => Deal.by('owner')).toThrow('no link of that name')
  expect(() => Company.with({ deals: Deal }, { limit: 51 })).toThrow('from 1 to 50')
  const deep = Company.with({ deals: Deal.with({ company: Company.with({ deals: Deal }) }) })
  expect(() => Deal.with({ company: deep })).toThrow('at most 3 relationships')
})
