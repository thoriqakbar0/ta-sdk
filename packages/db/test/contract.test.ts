import { AccessEvidence } from '@ta-sdk/core'
import { boolean, createTables, Database, email, model, models, RequestHeaders, text } from '@ta-sdk/db'
import { D1 } from '@ta-sdk/db/d1'
import { SQLite } from '@ta-sdk/db/sqlite'
import { describe, expect, expectTypeOf, it } from '@effect/vitest'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import { localD1 } from './local-d1.fixture.test.ts'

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
  const all = ['CreateContact', 'FindContact', 'ListContact']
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

const as = (id: string) => Effect.provideService(RequestHeaders, { 'x-actor': id })
const tagOf = <A, E extends { readonly _tag: string }, R>(effect: Effect.Effect<A, E, R>) =>
  Effect.map(Effect.flip(effect), (error) => error._tag)

const databases: ReadonlyArray<readonly [string, Layer.Layer<Database>]> = [
  ['SQLite', Layer.orDie(SQLite.layer({ filename: ':memory:' }))],
  ['local D1', Layer.orDie(Layer.unwrap(Effect.map(localD1, D1.layer)))],
]

for (const [name, database] of databases) {
  const migrated = Layer.effectDiscard(Effect.orDie(createTables([Contact]))).pipe(
    Layer.provideMerge(database),
  )
  const slow = 30_000

  describe(name, () => {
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
  type Found = Effect.Success<ReturnType<typeof Contact.find>>
  expectTypeOf<Found['status']>().toEqualTypeOf<string>()
  expectTypeOf<Found>().not.toHaveProperty('notes')
})

it('rejects declarations that cannot work', () => {
  expect(() => model('Bad', { id: text.editable() })).toThrow('managed by the SDK')
  expect(() => model('Bad', { secret: text })).toThrow('can never be set')
})
