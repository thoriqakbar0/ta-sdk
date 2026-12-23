import { AccessEvidence } from '@ta-sdk/core'
import {
  boolean,
  createTables,
  Database,
  email,
  type Id,
  model,
  models,
  RequestHeaders,
  text,
} from '@ta-sdk/db'
import { describe, expect, expectTypeOf, it } from '@effect/vitest'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import { as, databases, tagOf } from './databases.fixture.test.ts'

const Contact = model('Contact', {
  name: text.min(2).max(20).editable(),
  email: email.unique().editable(),
  phone: text.optional().editable(),
  active: boolean.default(true).editable(),
  status: text.default('lead').readonly(),
  notes: text.default('secret').optional(),
})

const sam = { name: 'Sam', email: 'sam@example.com' }

const setup = () => {
  const all = ['Create', 'Update', 'Delete', 'Find', 'List'].map((verb) => `${verb}Contact`)
  const people: Record<string, { scope?: string; grants: Set<string> }> = {
    ana: { scope: 'w1', grants: new Set(all) },
    ben: { scope: 'w2', grants: new Set(all) },
    lee: { scope: 'w1', grants: new Set(['ListContact']) },
    w1: { grants: new Set(all) },
  }
  const evidence = Layer.succeed(AccessEvidence, {
    resolve: (headers) =>
      Effect.sync(() => {
        const id = headers['x-actor'] ?? ''
        const found = people[id]
        if (!found) return undefined
        const scope = found.scope === undefined ? {} : { scope: found.scope }
        return { actor: { id, ...scope }, grants: found.grants }
      }),
  })
  // Everything the process keeps in memory. Used twice, it is a restart.
  const app = models('Crm', [Contact]).pipe(Layer.provide(evidence))
  return { people, app }
}

for (const [name, database] of databases) {
  const migrated = Layer.effectDiscard(Effect.orDie(createTables([Contact]))).pipe(
    Layer.provideMerge(database),
  )
  const slow = 30_000

  describe(name, () => {
    it.live(
      'reads back exactly the text it was given, or refuses it',
      () => {
        const { app } = setup()
        return Effect.gen(function* () {
          const odd = yield* Contact.create({ ...sam, phone: "a\0b '😀' \r\n é" })
          expect(yield* Contact.find(odd.id)).toEqual(odd)
          const broken = '😀'.slice(0, 1)
          expect(yield* tagOf(Contact.update(odd, { phone: broken }))).toBe('InvalidInput')
          expect(yield* tagOf(Contact.update(odd, { email: `${broken}@a.io` }))).toBe('InvalidInput')
        }).pipe(as('ana'), Effect.provide(app), Effect.provide(migrated))
      },
      slow,
    )

    it.live(
      'creates, finds and lists the public record',
      () => {
        const { app } = setup()
        return Effect.gen(function* () {
          const created = yield* Contact.create(sam)
          expect(created.id).toMatch(/^contact_[0-9a-f]{32}$/)
          expect(created.createdAt).toBeInstanceOf(Date)
          const { id, createdAt, updatedAt, ...rest } = created
          expect(rest).toEqual({ ...sam, revision: 1, active: true, status: 'lead' })
          expect(updatedAt).toEqual(createdAt)
          expect(yield* Contact.find(id)).toEqual(created)
          expect(yield* Contact.list()).toEqual([created])
          const full = yield* Contact.create({ name: 'Kim', email: 'k@x.io', phone: '1', active: false })
          expect(yield* Contact.find(full.id)).toMatchObject({ phone: '1', active: false })
          // The private field was stored, only never shown.
          const { drizzle } = yield* Database
          const rows = yield* drizzle.select().from(Contact.definition.table)
          expect(rows[0]).toMatchObject({ notes: 'secret' })
        }).pipe(as('ana'), Effect.provide(app), Effect.provide(migrated))
      },
      slow,
    )

    it.live(
      'refuses callers without the grant, and keeps scopes apart',
      () => {
        const { app, people } = setup()
        return Effect.gen(function* () {
          expect(yield* tagOf(Contact.create(sam))).toBe('AccessDenied')
          expect(yield* tagOf(Contact.create(sam).pipe(as('lee')))).toBe('AccessDenied')
          expect(yield* Contact.list().pipe(as('lee'))).toEqual([])
          const { id } = yield* Contact.create(sam).pipe(as('ana'))
          expect(yield* tagOf(Contact.find(id).pipe(as('ben')))).toBe('NotFound')
          expect(yield* tagOf(Contact.find('contact_missing').pipe(as('ana')))).toBe('NotFound')
          expect(yield* Contact.list().pipe(as('ben'))).toEqual([])
          // A person whose ID equals a workspace's ID does not see that workspace.
          expect(yield* Contact.list().pipe(as('w1'))).toEqual([])
          people['ana']?.grants.clear()
          expect(yield* tagOf(Contact.find(id).pipe(as('ana')))).toBe('AccessDenied')
        }).pipe(Effect.provide(app), Effect.provide(migrated))
      },
      slow,
    )

    it.live(
      'rejects bad input and protected fields before writing',
      () => {
        const { app } = setup()
        return Effect.gen(function* () {
          const bad = [
            { ...sam, name: 'S' },
            { ...sam, name: 'S'.repeat(21) },
            { ...sam, email: 'sam' },
            { name: 'Sam' },
            { ...sam, id: 'contact_mine' },
            { ...sam, scope: 'workspace:w2' },
            { ...sam, status: 'customer' },
            { ...sam, notes: 'mine' },
          ]
          for (const input of bad) {
            expect(yield* tagOf(Contact.create(input as typeof sam))).toBe('InvalidInput')
          }
          expect(yield* Contact.list()).toEqual([])
        }).pipe(as('ana'), Effect.provide(app), Effect.provide(migrated))
      },
      slow,
    )

    it.live(
      'keeps a unique value once per scope, also across a restart and a race',
      () => {
        const { app } = setup()
        return Effect.gen(function* () {
          const restarted = <A, E, R>(use: Effect.Effect<A, E, R>) =>
            use.pipe(Effect.provide(app, { local: true }))
          yield* restarted(Contact.create(sam).pipe(as('ana')))
          const refused = yield* restarted(Contact.create(sam).pipe(as('ana'), Effect.flip))
          expect(refused).toMatchObject({ _tag: 'NotUnique', model: 'Contact', fields: ['email'] })
          yield* restarted(Contact.create(sam).pipe(as('ben')))
          const results = yield* restarted(
            Effect.forEach(
              Array.from({ length: 10 }),
              () =>
                Contact.create({ name: 'Racer', email: 'race@example.com' }).pipe(
                  Effect.as('created'),
                  Effect.catch((error) => Effect.succeed(error._tag)),
                ),
              { concurrency: 'unbounded' },
            ).pipe(as('ana')),
          )
          expect(results.sort()).toEqual([...Array(9).fill('NotUnique'), 'created'])
          expect(yield* restarted(Contact.list().pipe(as('ana')))).toHaveLength(2)
          // Only the three accepted creates have a row.
          const { drizzle } = yield* Database
          expect(yield* drizzle.select().from(Contact.definition.table)).toHaveLength(3)
        }).pipe(Effect.provide(migrated))
      },
      slow,
    )

    it.live(
      'updates only what is given, for the revision the caller read',
      () => {
        const { app } = setup()
        return Effect.gen(function* () {
          const first = yield* Contact.create({ ...sam, phone: '1' })
          const second = yield* Contact.update(first, { name: 'Sarah', active: false })
          expect(second).toEqual({
            ...first,
            name: 'Sarah',
            active: false,
            revision: 2,
            updatedAt: second.updatedAt,
          })
          expect(second.updatedAt.getTime()).toBeGreaterThanOrEqual(first.updatedAt.getTime())
          expect(yield* Contact.find(first.id)).toEqual(second)

          expect(yield* tagOf(Contact.update(first, { name: 'Late' }))).toBe('Conflict')
          expect(yield* tagOf(Contact.delete(first))).toBe('Conflict')
          expect(yield* Contact.update(second, {})).toEqual(second)
          const third = yield* Contact.update(first.id, { phone: '2' }, { revision: 2 })
          expect(third).toMatchObject({ name: 'Sarah', phone: '2', revision: 3 })
          expect(yield* Contact.list()).toEqual([third])
          // The private field survived every update.
          const { drizzle } = yield* Database
          const rows = yield* drizzle.select().from(Contact.definition.table)
          expect(rows[0]).toMatchObject({ notes: 'secret' })
        }).pipe(as('ana'), Effect.provide(app), Effect.provide(migrated))
      },
      slow,
    )

    it.live(
      'refuses changes without the grant, from another scope or with bad input',
      () => {
        const { app } = setup()
        return Effect.gen(function* () {
          const contact = yield* Contact.create(sam).pipe(as('ana'))
          const change = Contact.update(contact, { name: 'Taken' })
          for (const [caller, expected] of [
            ['lee', 'AccessDenied'],
            ['ben', 'NotFound'],
            ['w1', 'NotFound'],
          ] as const) {
            expect(yield* tagOf(change.pipe(as(caller)))).toBe(expected)
            expect(yield* tagOf(Contact.delete(contact).pipe(as(caller)))).toBe(expected)
          }
          // Another scope cannot tell a wrong revision from a missing record.
          const guess = Contact.delete(contact.id, { revision: 9 })
          expect(yield* tagOf(guess.pipe(as('ben')))).toBe('NotFound')
          for (const bad of [
            { name: 'S' },
            { status: 'customer' },
            { notes: 'mine' },
            { scope: 'workspace:w2' },
            { revision: 7 },
          ]) {
            const update = Contact.update(contact, bad as { name: string })
            expect(yield* tagOf(update.pipe(as('ana')))).toBe('InvalidInput')
          }
          const noRevision = Contact.delete(contact.id, {} as { revision: number })
          expect(yield* tagOf(noRevision.pipe(as('ana')))).toBe('InvalidInput')
          expect(yield* Contact.find(contact.id).pipe(as('ana'))).toEqual(contact)
        }).pipe(Effect.provide(app), Effect.provide(migrated))
      },
      slow,
    )

    it.live(
      'keeps unique values right through updates, deletes and a restart',
      () => {
        const { app } = setup()
        return Effect.gen(function* () {
          const restarted = <A, E, R>(use: Effect.Effect<A, E, R>) =>
            use.pipe(Effect.provide(app, { local: true }))
          const kim = yield* restarted(Contact.create({ name: 'Kim', email: 'kim@example.com' }))
          const first = yield* restarted(Contact.create(sam))
          expect(yield* restarted(tagOf(Contact.update(kim, { email: sam.email })))).toBe('NotUnique')
          expect(yield* restarted(Contact.find(kim.id))).toEqual(kim)

          yield* restarted(Contact.delete(first))
          expect(yield* restarted(tagOf(Contact.find(first.id)))).toBe('NotFound')
          expect(yield* restarted(tagOf(Contact.update(first, { name: 'Back' })))).toBe('NotFound')
          expect(yield* restarted(tagOf(Contact.delete(first)))).toBe('NotFound')
          const moved = yield* restarted(Contact.update(kim, { email: sam.email }))
          expect(yield* restarted(Contact.list())).toEqual([moved])
        }).pipe(as('ana'), Effect.provide(migrated))
      },
      slow,
    )

    it.live(
      'lets one of ten racing changes win',
      () => {
        const { app } = setup()
        return Effect.gen(function* () {
          const contact = yield* Contact.create(sam)
          const outcomes = yield* Effect.forEach(
            Array.from({ length: 10 }, (_, n) => n),
            (n) =>
              Contact.update(contact, { name: `Racer ${n}` }).pipe(
                Effect.map((updated) => updated.name),
                Effect.catch((error) => Effect.succeed(error._tag)),
              ),
            { concurrency: 'unbounded' },
          )
          const winners = outcomes.filter((outcome) => outcome !== 'Conflict')
          expect(winners).toHaveLength(1)
          const found = yield* Contact.find(contact.id)
          expect(found).toMatchObject({ name: winners[0], revision: 2 })
        }).pipe(as('ana'), Effect.provide(app), Effect.provide(migrated))
      },
      slow,
    )
  })
}

it('infers what callers send and read', () => {
  type Input = Parameters<typeof Contact.create>[0]
  expectTypeOf<Input>().toEqualTypeOf<{
    readonly name: string
    readonly email: string
    readonly phone?: string
    readonly active?: boolean
  }>()
  type Change = Parameters<typeof Contact.update>[1]
  expectTypeOf<Change>().toEqualTypeOf<Partial<Input>>()
  type Found = Effect.Success<ReturnType<typeof Contact.find>>
  expectTypeOf<Found['status']>().toEqualTypeOf<string>()
  expectTypeOf<Found>().not.toHaveProperty('notes')
})

it('rejects declarations that cannot work', () => {
  expect(() => model('Bad', { id: text.editable() })).toThrow('managed by the SDK')
  expect(() => model('Bad', { secret: text })).toThrow('can never be set')
})

it('gives each model its own ID type', () => {
  const Deal = model('Deal', { title: text.editable() })
  type ContactId = Id<typeof Contact>
  type DealId = Id<typeof Deal>
  expectTypeOf<ContactId>().toEqualTypeOf<`contact_${string}`>()
  expectTypeOf<Effect.Success<ReturnType<typeof Deal.find>>['id']>().toEqualTypeOf<DealId>()
  expectTypeOf<ContactId>().not.toExtend<Parameters<typeof Deal.find>[0]>()
  expectTypeOf<string>().not.toExtend<Parameters<typeof Deal.find>[0]>()
  const updateDeal: (deal: Effect.Success<ReturnType<typeof Deal.find>>) => unknown = (deal) =>
    // @ts-expect-error a deal is not a contact
    Contact.update(deal, {})
  expect(updateDeal).toBeTypeOf('function')

  const fromUrl: string = 'contact_1'
  if (Contact.isId(fromUrl)) expectTypeOf(fromUrl).toEqualTypeOf<ContactId>()
  expect([fromUrl, 'deal_1', 'contact', undefined].map(Contact.isId)).toEqual([true, false, false, false])
})
