import { AccessEvidence } from '@ta-sdk/core'
import {
  belongsTo,
  createTables,
  type Id,
  inspect,
  model,
  models,
  text,
} from '@ta-sdk/db'
import { describe, expect, expectTypeOf, it } from '@effect/vitest'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import { as, databases, tagOf } from './databases.fixture.test.ts'

const Company = model('Company', { name: text.editable() })
const Person = model('Person', { name: text.editable() })
const Deal = model('Deal', {
  title: text.editable(),
  company: belongsTo(Company).editable(),
  buyer: belongsTo(Person).optional().editable(),
  referrer: belongsTo(Person).optional(),
  seller: belongsTo(Person).nullable().optional().editable(),
}).actions({
  hand: { set: ['buyerId'] },
  release: { set: { sellerId: null } },
  credit: { input: { to: text }, set: (_, { to }) => ({ referrerId: to as Id<typeof Person> }) },
})
const list = [Company, Person, Deal]

const evidence = Layer.succeed(AccessEvidence, {
  resolve: (headers) =>
    Effect.succeed({
      actor: { id: headers['x-actor'] ?? '' },
      grants: new Set(list.flatMap(({ definition }) => definition.operations)),
    }),
})
const app = models('Crm', list).pipe(Layer.provide(evidence))

for (const [name, database] of databases) {
  const migrated = Layer.effectDiscard(Effect.orDie(createTables(list))).pipe(
    Layer.provideMerge(database),
  )
  const slow = 30_000

  describe(name, () => {
    it.live(
      'points only to a record in the same scope',
      () =>
        Effect.gen(function* () {
          const acme = yield* Company.create({ name: 'Acme' })
          const deal = yield* Deal.create({ title: 'Site', companyId: acme.id })
          expect(deal).toMatchObject({ companyId: acme.id, revision: 1 })
          expect(deal).not.toHaveProperty('buyerId')
          expect(yield* Deal.find(deal.id)).toEqual(deal)

          const theirs = yield* Company.create({ name: 'Other' }).pipe(as('ben'))
          const missing = { _tag: 'MissingReference', model: 'Deal', field: 'companyId' }
          for (const companyId of [theirs.id, 'company_none'] as const) {
            const create = Deal.create({ title: 'Logo', companyId })
            expect(yield* Effect.flip(create)).toMatchObject(missing)
            expect(yield* Effect.flip(Deal.update(deal, { companyId }))).toMatchObject(missing)
          }
          const wrongModel = { title: 'Logo', companyId: deal.id as never }
          expect(yield* tagOf(Deal.create(wrongModel))).toBe('InvalidInput')
          expect(yield* Deal.list()).toEqual([deal])

          const sam = yield* Person.create({ name: 'Sam' })
          const handed = yield* deal.hand({ buyerId: sam.id })
          expect(handed).toMatchObject({ buyerId: sam.id, revision: 2 })
          const sold = yield* Deal.update(handed, { sellerId: sam.id })
          const cleared = yield* Deal.update(sold, { sellerId: null })
          expect([handed.sellerId, sold.sellerId, cleared.sellerId]).toEqual([null, sam.id, null])
          // The private field stays private when it is the one that failed.
          const refused = yield* Effect.flip(cleared.credit({ to: 'person_none' }))
          expect(refused).toMatchObject({ _tag: 'MissingReference', model: 'Deal' })
          expect(refused).not.toHaveProperty('field')
          expect(yield* tagOf(cleared.credit({ to: 'none' }))).toBe('InvalidChange')
        }).pipe(as('ana'), Effect.provide(app), Effect.provide(migrated)),
      slow,
    )

    it.live(
      'keeps a record that others point to',
      () =>
        Effect.gen(function* () {
          const acme = yield* Company.create({ name: 'Acme' })
          const sam = yield* Person.create({ name: 'Sam' })
          const plain = yield* Deal.create({ title: 'Site', companyId: acme.id })
          const deal = yield* plain.credit({ to: sam.id })
          for (const remove of [Company.delete(acme), Person.delete(sam)]) {
            const refused = yield* Effect.flip(remove)
            expect(refused).toMatchObject({ _tag: 'StillReferenced', by: ['Deal'] })
          }
          expect(yield* Company.find(acme.id)).toEqual(acme)

          // An app that does not know about deals still gets the reason, and quickly.
          const admin = models('Admin', [Company]).pipe(Layer.provide(evidence))
          const blind = yield* Effect.flip(Company.delete(acme).pipe(Effect.provide(admin)))
          expect(blind).toMatchObject({ _tag: 'StillReferenced', by: [] })

          yield* Deal.delete(deal)
          yield* Company.delete(acme)
          expect(yield* tagOf(Company.find(acme.id))).toBe('NotFound')
        }).pipe(as('ana'), Effect.provide(app), Effect.provide(migrated)),
      slow,
    )

    it.live(
      'never leaves a link to nothing when a delete and a create race',
      () =>
        Effect.gen(function* () {
          for (let round = 0; round < 5; round++) {
            const acme = yield* Company.create({ name: `Acme ${round}` })
            const [created, deleted] = yield* Effect.all(
              [
                Effect.result(Deal.create({ title: 'Site', companyId: acme.id })),
                Effect.result(Company.delete(acme)),
              ],
              { concurrency: 'unbounded' },
            )
            const failures = [created, deleted].flatMap((result) =>
              result._tag === 'Failure' ? [result.failure._tag] : [],
            )
            expect(failures).toHaveLength(1)
            expect(['MissingReference', 'StillReferenced']).toContain(failures[0])
          }
        }).pipe(as('ana'), Effect.provide(app), Effect.provide(migrated)),
      slow,
    )
  })
}

it('infers IDs and explains itself', () => {
  type Input = Parameters<typeof Deal.create>[0]
  expectTypeOf<Input>().toEqualTypeOf<{
    readonly title: string
    readonly companyId: Id<typeof Company>
    readonly buyerId?: Id<typeof Person>
    readonly sellerId?: Id<typeof Person> | null
  }>()
  type Found = Effect.Success<ReturnType<typeof Deal.find>>
  expectTypeOf<Found['companyId']>().toEqualTypeOf<`company_${string}`>()
  expectTypeOf<Found>().not.toHaveProperty('referrerId')

  const { fields, operations } = inspect(Deal)
  expect(fields['companyId']).toMatchObject({ type: 'id', of: 'Company', access: 'editable' })
  expect(String(inspect(Deal))).toContain('companyId   Company ID, callers read and set it')
  expect(operations['create']?.failures.map(({ code }) => code)).toContain('MissingReference')
  expect(operations['release']?.failures.map(({ code }) => code)).not.toContain('MissingReference')
  const Quiet = model('Quiet', { company: belongsTo(Company).nullable().optional().unique() })
  const codes = inspect(Quiet).operations['create']?.failures.map(({ code }) => code)
  expect(codes).toEqual(['AccessDenied', 'InvalidInput', 'NotFound'])
})

it('refuses a link that cannot work', () => {
  expect(() => model('Task_line', {})).toThrow('Use letters and digits')
  expect(Company.isId('company_')).toBe(false)
  expect(() => models('Crm', [Deal, Person])).toThrow('points to Company, which Crm does not list')
  expect(() => model('Bad', { company: belongsTo(Company), companyId: text })).toThrow('companyId')
})
