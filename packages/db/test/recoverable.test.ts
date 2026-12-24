import { AccessEvidence } from '@ta-sdk/core'
import { belongsTo, createTables, Database, inspect, integer, model, models, Operations, text } from '@ta-sdk/db'
import { describe, expect, expectTypeOf, it } from '@effect/vitest'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import * as Stream from 'effect/Stream'
import { as, databases, tagOf } from './databases.fixture.test.ts'

const Company = model('Company', { name: text.editable() }).recoverable()
const Deal = model('Deal', {
  title: text.unique().editable(),
  number: integer.nullable().optional().unique({ includeDeleted: true }).editable(),
  amount: integer.default(0).editable(),
  company: belongsTo(Company).nullable().optional().editable(),
  partner: belongsTo(Company).nullable().optional().editable(),
})
  .actions({ raise: { set: ({ amount }) => ({ amount: amount + 1 }) }, move: { set: ['companyId'] } })
  .recoverable()
// Not recoverable, and it points to a model that is.
const Note = model('Note', { body: text.editable(), deal: belongsTo(Deal).editable() })
const list = [Company, Deal, Note]

/** Runs once the given number of calls was allowed, just before the next one. */
let afterCalls: { left: number; run: Effect.Effect<unknown> } | undefined
const evidence = Layer.succeed(AccessEvidence, {
  resolve: (headers) =>
    Effect.gen(function* () {
      if (afterCalls && afterCalls.left-- === 0) {
        const { run } = afterCalls
        afterCalls = undefined
        yield* run
      }
      const id = headers['x-actor'] ?? ''
      const all = list.flatMap(({ definition }) => definition.operations)
      const grants = id.startsWith('only ') ? [id.slice(5)] : all
      return { actor: { id, scope: id === 'ben' ? 'other' : 'team' }, grants: new Set(grants) }
    }),
})
const app = models('Crm', list).pipe(Layer.provide(evidence))
const titles = (deals: ReadonlyArray<{ readonly title: string }>) => deals.map(({ title }) => title).join(' ')
type Call = Effect.Effect<unknown, { readonly _tag: string }, Operations>
const outcome = (effect: Call) =>
  effect.pipe(
    Effect.as('done'),
    Effect.catch((error) => Effect.succeed(error._tag as string)),
  )

for (const [name, database] of databases) {
  const migrated = Layer.effectDiscard(Effect.orDie(createTables(list))).pipe(
    Layer.provideMerge(database),
  )
  const slow = 60_000
  const run = <A, E>(test: Effect.Effect<A, E, any>) =>
    test.pipe(as('ana'), Effect.provide(app), Effect.provide(migrated)) as Effect.Effect<A, E>

  describe(name, () => {
    it.live('hides a deleted record from every ordinary read, and brings it back as it was', () =>
      run(
        Effect.gen(function* () {
          const deal = yield* Deal.create({ title: 'a', amount: 5 })
          expect(deal.deletedAt).toBeNull()
          expect(yield* Deal.delete(deal)).toBeUndefined()

          expect(yield* tagOf(Deal.find(deal.id))).toBe('NotFound')
          expect(yield* tagOf(Deal.where({}).find(deal.id))).toBe('NotFound')
          expect(yield* tagOf(Deal.first())).toBe('NotFound')
          expect(yield* Deal.list()).toEqual([])
          expect((yield* Deal.paginate()).items).toEqual([])
          expect(Array.from(yield* Stream.runCollect(Deal.stream()))).toEqual([])
          expect([yield* Deal.count(), yield* Deal.exists()]).toEqual([0, false])

          const gone = yield* Deal.deleted.find(deal.id)
          expect(gone).toEqual({ ...deal, revision: 2, updatedAt: gone.deletedAt, deletedAt: gone.deletedAt })
          expect(gone.deletedAt).toBeInstanceOf(Date)
          expect(gone).not.toHaveProperty('raise')
          for (const version of [gone, { id: deal.id, revision: 1 }]) {
            expect(yield* tagOf(Deal.update(version, { amount: 6 }))).toBe('NotFound')
            expect(yield* tagOf(Deal.delete(version))).toBe('NotFound')
          }
          expect(yield* tagOf(deal.raise())).toBe('NotFound')

          const back = yield* Deal.restore(gone)
          expect(back).toEqual({ ...deal, revision: 3, updatedAt: back.updatedAt })
          expect(yield* Deal.find(deal.id)).toEqual(back)
          expect(yield* Deal.deleted.list()).toEqual([])
          expect(yield* back.raise()).toMatchObject({ amount: 6, revision: 4, deletedAt: null })
        }),
      ), slow)

    it.live('takes the revision last read, and says NotFound for a restore of a live record', () =>
      run(
        Effect.gen(function* () {
          const deal = yield* Deal.create({ title: 'a' })
          expect(yield* tagOf(Deal.restore(deal))).toBe('NotFound')
          const changed = yield* deal.raise()
          expect(yield* tagOf(Deal.delete(deal))).toBe('Conflict')
          yield* Deal.delete(deal.id, { revision: changed.revision })
          expect(yield* tagOf(Deal.restore(deal))).toBe('Conflict')
          expect(yield* tagOf(Deal.forceDelete(deal))).toBe('Conflict')
          expect(yield* tagOf(Deal.restore(deal.id, {} as { revision: number }))).toBe('InvalidInput')
          const back = yield* Deal.restore(deal.id, { revision: 3 })
          yield* Deal.delete(back)
          expect(yield* tagOf(Deal.restore(deal.id, { revision: 3 }))).toBe('Conflict')
          yield* Deal.forceDelete(deal.id, { revision: 5 })
          const last = { id: deal.id, revision: 5 }
          for (const again of [Deal.restore(last), Deal.forceDelete(last), Deal.delete(last)]) {
            expect(yield* outcome(again)).toBe('NotFound')
          }
          expect(yield* Deal.deleted.exists()).toBe(false)

          // Also a record nobody deleted first, and no row stays behind.
          yield* Deal.forceDelete(yield* Deal.create({ title: 'a' }))
          const { drizzle } = yield* Database
          expect(yield* drizzle.select().from(Deal.definition.table)).toEqual([])
        }),
      ), slow)

    it.live('needs a grant of its own for each operation, and keeps to the workspace', () =>
      run(
        Effect.gen(function* () {
          const live = yield* Deal.create({ title: 'live' })
          const deleted = yield* Deal.create({ title: 'gone' })
          yield* Deal.delete(deleted)
          const gone = yield* Deal.deleted.first()
          const calls: ReadonlyArray<readonly [string, Call]> = [
            ['DeleteDeal', Deal.delete(live)],
            ['RestoreDeal', Deal.restore(gone)],
            ['RestoreDeal', Deal.deleted.list()],
            ['RestoreDeal', Deal.deleted.find(gone.id)],
            ['RestoreDeal', Deal.deleted.where({ title: 'x' }).count()],
            ['RestoreDeal', Stream.runDrain(Deal.deleted.stream())],
            ['ForceDeleteDeal', Deal.forceDelete(gone)],
          ]
          const grants = ['ListDeal', 'FindDeal', 'UpdateDeal', 'DeleteDeal', 'RestoreDeal', 'ForceDeleteDeal', 'ListDeletedDeal']
          for (const [needed, call] of calls) {
            for (const grant of grants.filter((grant) => grant !== needed)) {
              const refused = yield* Effect.flip(call.pipe(as(`only ${grant}`)))
              expect(refused).toMatchObject({ _tag: 'AccessDenied', operation: needed })
            }
          }
          for (const call of [Deal.delete(live), Deal.restore(gone), Deal.forceDelete(gone), Deal.deleted.find(gone.id)]) {
            expect(yield* outcome(call).pipe(as('ben'))).toBe('NotFound')
          }
          expect(yield* Deal.deleted.list().pipe(as('ben'))).toEqual([])
          expect(yield* Deal.deleted.list().pipe(as('only RestoreDeal'))).toEqual([gone])
          yield* Deal.restore(gone).pipe(as('only RestoreDeal'))
          expect(yield* Deal.count()).toBe(2)
        }),
      ), slow)

    it.live('lets one of many win when they delete, restore or change at once', () =>
      run(
        Effect.gen(function* () {
          const race = (calls: ReadonlyArray<Call>) =>
            Effect.map(Effect.all(calls.map(outcome), { concurrency: 'unbounded' }), (all) => all.sort())
          const five = (call: Call) => Array.from({ length: 5 }, () => call)
          const deal = yield* Deal.create({ title: 'a' })
          expect(yield* race(five(Deal.delete(deal)))).toEqual([...Array(4).fill('NotFound'), 'done'])
          const gone = yield* Deal.deleted.first()
          expect(yield* race(five(Deal.restore(gone)))).toEqual([...Array(4).fill('NotFound'), 'done'])
          expect(yield* Deal.find(deal.id)).toMatchObject({ revision: 3 })

          const mixed = yield* race([Deal.delete(deal.id, { revision: 3 }), Deal.update(deal.id, { amount: 1 }, { revision: 3 })])
          expect(mixed).toHaveLength(2)
          expect(mixed.filter((tag) => tag === 'done')).toHaveLength(1)
        }),
      ), slow)

    it.live('frees a unique value on delete, unless includeDeleted keeps it', () =>
      run(
        Effect.gen(function* () {
          const first = yield* Deal.create({ title: 'a', number: 1 })
          expect(yield* Effect.flip(Deal.create({ title: 'a' }))).toMatchObject({ _tag: 'NotUnique', fields: ['title'] })
          yield* Deal.delete(first)
          const kept = yield* Effect.flip(Deal.create({ title: 'b', number: 1 }))
          expect(kept).toMatchObject({ _tag: 'NotUnique', fields: ['number'] })
          const second = yield* Deal.create({ title: 'a' })

          const gone = yield* Deal.deleted.first()
          expect(yield* Effect.flip(Deal.restore(gone))).toMatchObject({ _tag: 'NotUnique', fields: ['title'] })
          expect(yield* Deal.deleted.list()).toEqual([gone])
          expect(yield* Deal.list()).toEqual([second])

          // Two deleted records may hold the same value. Only one of them can come back.
          yield* Deal.delete(second)
          const both = yield* Deal.deleted.list()
          expect(titles(both)).toBe('a a')
          const back = yield* Effect.all(both.map((deal) => outcome(Deal.restore(deal))), { concurrency: 'unbounded' })
          expect(back.toSorted()).toEqual(['NotUnique', 'done'])
          yield* Deal.forceDelete(yield* Deal.find(both[back.indexOf('done')]!.id))
          yield* Deal.forceDelete(yield* Deal.deleted.first())
          expect(yield* Deal.create({ title: 'a', number: 1 })).toMatchObject({ number: 1 })
        }),
      ), slow)

    it.live('lets either a restore or a new record have a value they both want', () =>
      run(
        Effect.gen(function* () {
          for (let round = 0; round < 5; round += 1) {
            const title = `round ${round}`
            yield* Deal.delete(yield* Deal.create({ title }))
            const gone = yield* Deal.deleted.where({ title }).first()
            const results = yield* Effect.all([outcome(Deal.restore(gone)), outcome(Deal.create({ title }))], {
              concurrency: 'unbounded',
            })
            expect(results.toSorted()).toEqual(['NotUnique', 'done'])
            expect(yield* Deal.where({ title }).count()).toBe(1)
          }
        }),
      ), slow)

    it.live('keeps links to a deleted record, and refuses new ones', () =>
      run(
        Effect.gen(function* () {
          const acme = yield* Company.create({ name: 'Acme' })
          const deal = yield* Deal.create({ title: 'a', companyId: acme.id })
          const other = yield* Deal.create({ title: 'b' })
          yield* Company.delete(acme)

          expect(yield* Deal.with({ company: Company }).list()).toMatchObject([
            { title: 'a', companyId: acme.id, company: null },
            { title: 'b', company: null },
          ])
          const gone = yield* Deal.with({ company: Company.deleted }).find(deal.id)
          expect(gone.company).toMatchObject({ name: 'Acme', deletedAt: expect.any(Date) })

          const missing = (field: string) => ({ _tag: 'MissingReference', model: 'Deal', field })
          const link = { companyId: acme.id }
          expect(yield* Effect.flip(Deal.create({ title: 'c', ...link }))).toMatchObject(missing('companyId'))
          expect(yield* Effect.flip(Deal.update(other, link))).toMatchObject(missing('companyId'))
          expect(yield* Effect.flip(other.move(link))).toMatchObject(missing('companyId'))
          expect(yield* Deal.find(other.id)).toEqual(other)

          // A form that sends every field back does not make a new link.
          const saved = yield* Deal.update(deal, { title: 'a2', ...link })
          expect(saved).toMatchObject({ title: 'a2', ...link })
          const wrong = Deal.update(saved, { ...link, partnerId: acme.id })
          expect(yield* Effect.flip(wrong)).toMatchObject(missing('partnerId'))

          // The deal comes back with its link, though the company is still deleted.
          yield* Deal.delete(saved)
          const back = yield* Deal.restore(yield* Deal.deleted.first())
          expect(back).toMatchObject(link)
          yield* Company.restore(yield* Company.deleted.first())
          expect((yield* Deal.with({ company: Company }).find(deal.id)).company).toMatchObject({ name: 'Acme' })
          expect(yield* Deal.update(other, link)).toMatchObject(link)
        }),
      ), slow)

    it.live('deletes for good only what nothing points to, deleted records included', () =>
      run(
        Effect.gen(function* () {
          const acme = yield* Company.create({ name: 'Acme' })
          const deal = yield* Deal.create({ title: 'a', companyId: acme.id })
          const note = yield* Note.create({ body: 'hi', dealId: deal.id })
          yield* Deal.delete(deal)
          expect((yield* Note.with({ deal: Deal }).first()).deal).toBeNull()
          expect((yield* Company.with({ deals: Deal.by('company') }).first()).deals.items).toEqual([])
          expect((yield* Company.with({ deals: Deal.deleted.by('company') }).first()).deals.items).toHaveLength(1)
          yield* Company.delete(acme)

          const gone = yield* Company.deleted.first()
          const goneDeal = yield* Deal.deleted.first()
          expect(yield* Effect.flip(Company.forceDelete(gone))).toMatchObject({ _tag: 'StillReferenced', by: ['Deal'] })
          expect(yield* Effect.flip(Deal.forceDelete(goneDeal))).toMatchObject({ _tag: 'StillReferenced', by: ['Note'] })
          yield* Note.delete(note)
          yield* Deal.forceDelete(goneDeal)
          yield* Company.forceDelete(gone)
          expect(yield* Company.deleted.count()).toBe(0)
        }),
      ), slow)

    it.live('never makes a link to a record that is already deleted, also in a race', () =>
      run(
        Effect.gen(function* () {
          for (let round = 0; round < 5; round += 1) {
            const acme = yield* Company.create({ name: 'Acme' })
            const deal = yield* Deal.create({ title: `old ${round}` })
            const [removed, ...links] = yield* Effect.all(
              [
                outcome(Company.delete(acme)),
                outcome(Deal.create({ title: `new ${round}`, companyId: acme.id })),
                outcome(Deal.update(deal, { companyId: acme.id })),
              ],
              { concurrency: 'unbounded' },
            )
            expect(removed).toBe('done')
            for (const link of links) expect(['done', 'MissingReference']).toContain(link)
            expect(yield* Deal.where({ companyId: acme.id }).count()).toBe(links.filter((link) => link === 'done').length)
          }
        }),
      ), slow)

    it.live('reads deleted records with where, orderBy, first, count, pages and streams', () =>
      run(
        Effect.gen(function* () {
          for (const [index, title] of ['a', 'b', 'c', 'd'].entries()) {
            const deal = yield* Deal.create({ title, amount: index })
            if (title !== 'd') yield* Deal.delete(deal)
            yield* Effect.sleep(2)
          }
          expect(titles(yield* Deal.deleted.list())).toBe('a b c')
          const latest = Deal.deleted.orderBy({ deletedAt: 'desc' })
          expect(titles(yield* latest.list())).toBe('c b a')
          const { deletedAt } = yield* latest.first()
          expect(yield* Deal.deleted.where({ deletedAt: { min: deletedAt } }).count()).toBe(1)
          expect(titles(yield* Deal.deleted.where({ amount: { min: 1 } }).list())).toBe('b c')
          expect(titles(Array.from(yield* Stream.runCollect(latest.stream())))).toBe('c b a')

          const page = yield* Deal.deleted.paginate({ limit: 2 })
          expect(titles(page.items)).toBe('a b')
          // A cursor of the deleted records does not fit the ordinary ones.
          expect(yield* tagOf(Deal.paginate({ after: page.nextCursor! }))).toBe('InvalidInput')
          yield* Deal.restore(page.items[0]!)
          expect(titles((yield* Deal.deleted.paginate({ limit: 2, after: page.nextCursor! })).items)).toBe('c')

          // An ordinary read has nothing to find by this, so it refuses instead of giving nothing.
          expect(yield* tagOf(Deal.where({ deletedAt: null } as {}).list())).toBe('InvalidInput')
          expect(yield* tagOf(Deal.orderBy({ deletedAt: 'asc' } as {}).list())).toBe('InvalidInput')
        }),
      ), slow)

    it.live('pages and streams on while records are deleted', () =>
      run(
        Effect.gen(function* () {
          for (const title of ['a', 'b', 'c', 'd', 'e']) yield* Deal.create({ title })
          const [a, b, c] = yield* Deal.list()
          const page = yield* Deal.paginate({ limit: 2 })
          // Before the cursor, the one it was made from, and after it.
          for (const deal of [a!, b!, c!]) yield* Deal.delete(deal)
          const next = yield* Deal.paginate({ limit: 2, after: page.nextCursor! })
          expect([titles(next.items), next.hasMore]).toEqual(['d e', false])

          const { execute } = yield* Database
          yield* execute(`with recursive n(i) as (select 1 union all select i + 1 from n where i < 300)
            insert into deal (id, scope, revision, createdAt, updatedAt, title, amount)
            select 'deal_' || i, scope, 1, createdAt + i, updatedAt, 'n' || i, i from deal, n where title = 'e'`)
          afterCalls = { left: 1, run: execute(`update deal set deletedAt = 1 where amount > 290`).pipe(Effect.orDie) }
          const seen = Array.from(yield* Stream.runCollect(Deal.stream()))
          expect(seen).toHaveLength(2 + 290)
        }),
      ), slow)

    it.live('reads with as many conditions as any other model', () =>
      run(
        Effect.gen(function* () {
          for (const title of ['a', 'b']) yield* Deal.create({ title })
          const full = Array.from({ length: 50 }).reduce<ReturnType<typeof Deal.where>>(
            (query) => query.where({ amount: { min: 0 } }),
            Deal.where({}),
          )
          const { nextCursor } = yield* full.orderBy({ amount: 'desc', title: 'asc' }).paginate({ limit: 1 })
          const rest = yield* full.orderBy({ amount: 'desc', title: 'asc' }).paginate({ after: nextCursor! })
          expect(titles(rest.items)).toBe('b')
        }),
      ), slow)
  })
}

it('gives a model without recoverable() nothing of it', () => {
  // @ts-expect-error it has no deleted records
  expect(Note.deleted).toBeUndefined()
  // @ts-expect-error it cannot restore
  expect(() => Note.restore({ id: 'note_1', revision: 1 })).toThrow(TypeError)
  // @ts-expect-error its delete is for good already
  expect(() => Note.forceDelete({ id: 'note_1', revision: 1 })).toThrow(TypeError)
  type Found = Effect.Success<ReturnType<typeof Note.find>>
  expectTypeOf<Found>().not.toHaveProperty('deletedAt')
  expectTypeOf<Effect.Error<ReturnType<typeof Note.delete>>['_tag']>().toEqualTypeOf<
    'AccessDenied' | 'InvalidInput' | 'NotFound' | 'Conflict' | 'InvalidRecord' | 'StillReferenced'
  >()
  expect(Object.keys(Note.definition.table)).not.toContain('deletedAt')

  // Those names stay free, as they were before recoverable() existed.
  const Trip = model('Trip', { deletedAt: text.editable() }).actions({ restore: { set: { deletedAt: 'x' } } })
  expect(Trip.restore.operation).toBe('RestoreTrip')

  const Kept = model('Kept', { code: text.unique({ includeDeleted: true }).editable() })
  const message = 'Kept.code is unique with includeDeleted, but Kept keeps no deleted records'
  // @ts-expect-error includeDeleted needs recoverable()
  expect(() => models('Crm', [Kept])).toThrow(message)
  // @ts-expect-error the same wherever the model goes
  void inspect(Kept)
  expect(() => models('Crm', [Kept.recoverable()])).not.toThrow()
})

it('explains itself through inspect', () => {
  const { recoverable, fields, operations } = inspect(Deal)
  expect(recoverable).toBe(true)
  expect(inspect(Note).recoverable).toBe(false)
  expect(fields['number']).toMatchObject({ unique: true, includeDeleted: true })
  expect(fields['title']).not.toHaveProperty('includeDeleted')
  const codes = (key: string) => operations[key]?.failures.map(({ code }) => code).slice(2)
  expect(codes('delete')).toEqual(['NotFound', 'Conflict', 'InvalidRecord'])
  expect(codes('restore')).toEqual(['NotFound', 'Conflict', 'InvalidRecord', 'NotUnique'])
  expect(codes('forceDelete')).toEqual(['NotFound', 'Conflict', 'InvalidRecord', 'StillReferenced'])
  // Without a value that could be taken, a restore cannot clash.
  expect(inspect(Company).operations['restore']?.failures.map(({ code }) => code)).not.toContain('NotUnique')
  const reads = Object.keys(operations).filter((key) => key.startsWith('deleted.'))
  expect(reads).toHaveLength(8)
  for (const key of reads) expect(operations[key]?.grant).toBe('RestoreDeal')
  expect(operations['deleted.list']?.filters).toContain('deletedAt')
  expect(operations['list']?.filters).not.toContain('deletedAt')

  const text = String(inspect(Deal))
  expect(text).toContain('Deal, whose deleted records can be restored\n')
  expect(text).toContain('unique, also among deleted records, optional')
  expect(text).toContain('forceDelete needs the grant ForceDeleteDeal\n  takes    the record you read')
})

it('says what recoverable() changes in the types, and which names it needs', () => {
  type Found = Effect.Success<ReturnType<typeof Deal.find>>
  expectTypeOf<Found['deletedAt']>().toEqualTypeOf<null>()
  // However it is read, it is the same record.
  const chosen = Deal.where({})
  expectTypeOf<Effect.Success<ReturnType<typeof Deal.first>>>().toEqualTypeOf<Found>()
  expectTypeOf<Effect.Success<ReturnType<typeof Deal.list>>[number]>().toEqualTypeOf<Found>()
  expectTypeOf<Effect.Success<ReturnType<typeof Deal.paginate>>['items'][number]>().toEqualTypeOf<Found>()
  expectTypeOf<Stream.Success<ReturnType<typeof Deal.stream>>>().toEqualTypeOf<Found>()
  expectTypeOf<Effect.Success<ReturnType<typeof chosen.find>>>().toEqualTypeOf<Found>()
  type Gone = Effect.Success<ReturnType<typeof Deal.deleted.list>>[number]
  expectTypeOf<Gone['deletedAt']>().toEqualTypeOf<Date>()
  expectTypeOf<Gone>().not.toHaveProperty('raise')
  type Raised = Effect.Success<ReturnType<Found['raise']>>
  expectTypeOf<Raised['deletedAt']>().toEqualTypeOf<null>()
  expectTypeOf<Effect.Error<ReturnType<typeof Deal.delete>>['_tag']>().toEqualTypeOf<
    'AccessDenied' | 'InvalidInput' | 'NotFound' | 'Conflict' | 'InvalidRecord'
  >()
  expectTypeOf<Effect.Error<ReturnType<typeof Deal.restore>>['_tag']>().toEqualTypeOf<
    'AccessDenied' | 'InvalidInput' | 'NotFound' | 'Conflict' | 'InvalidRecord' | 'NotUnique'
  >()
  // The link is required, and its record can still be a deleted one.
  const notes = Note.with({ deal: Deal })
  expectTypeOf<null>().toExtend<Effect.Success<ReturnType<typeof notes.first>>['deal']>()

  // @ts-expect-error only deleted records have a time to filter by
  void Deal.where({ deletedAt: { min: new Date() } })
  // @ts-expect-error the server sets it
  void Deal.create({ title: 'a', deletedAt: null })

  // @ts-expect-error taken by recoverable()
  expect(() => Company.actions({ restore: { set: { name: 'x' } } })).toThrow('Company.restore already means')
  // @ts-expect-error the server sets it, so an action cannot
  expect(() => Company.actions({ hide: { set: { deletedAt: null } } })).toThrow('Company.hide sets values')
  const Listing = model('Listing', { name: text.editable() }).recoverable().actions({ listDeleted: { set: { name: 'x' } } })
  expect(() => models('Crm', [Listing])).toThrow('Two operations are named ListDeletedListing')
  const DealSoft = model('DealSoft', { name: text.editable() })
  expect(() => models('Crm', [Company, Deal, DealSoft])).toThrow('Two models log DealSoftDeleted')
  const Trip = model('Trip', { name: text.editable() }).actions({ restore: { set: { name: 'x' } } })
  // @ts-expect-error the action has a name recoverable() needs
  expect(() => Trip.recoverable()).toThrow('Trip.restore is taken')
  const Visit = model('Visit', { deletedAt: text.editable() })
  // @ts-expect-error so has the field
  expect(() => Visit.recoverable()).toThrow('Visit.deletedAt is managed by the SDK')

  const Old = model('Company', { name: text.editable() })
  const Task = model('Task', { company: belongsTo(Old).editable() })
  expect(() => models('Crm', [Company, Task])).toThrow('points to Company as it was before .recoverable()')
})
