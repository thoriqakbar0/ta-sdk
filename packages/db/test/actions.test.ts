import { AccessEvidence } from '@ta-sdk/core'
import { boolean, createTables, Database, email, type InvalidChange, model, models, text } from '@ta-sdk/db'
import { describe, expect, expectTypeOf, it } from '@effect/vitest'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import { as, databases, tagOf } from './databases.fixture.test.ts'

const Contact = model('Contact', {
  name: text.min(2).max(6).editable(),
  email: email.unique().editable(),
  phone: text.optional().editable(),
  archived: boolean.default(false).readonly(),
  notes: text.max(9).default('new'),
  badge: text.unique().optional(),
})
  .actions({
    archive: { set: { archived: true, notes: 'archived' } },
    award: { set: { badge: 'gold' } },
    rename: { set: ['name'] },
    reach: { set: ['email', 'phone'] },
  })
  .actions({
    shout: { set: (contact) => ({ name: `${contact.name}!` }) },
    spill: { set: () => ({ notes: 'far too long' }) },
    toggle: { set: ({ archived }) => ({ archived: !archived }) },
    nothing: { set: () => ({}) },
  })

const sam = { name: 'Sam', email: 'sam@example.com' }
const actions = ['Archive', 'Award', 'Rename', 'Reach', 'Shout', 'Spill', 'Toggle', 'Nothing']

const setup = () => {
  const all = ['Create', 'Update', 'Delete', 'Find', 'List', ...actions]
  const people: Record<string, { scope: string; grants: Set<string> }> = {
    ana: { scope: 'w1', grants: new Set(all.map((verb) => `${verb}Contact`)) },
    ben: { scope: 'w2', grants: new Set(all.map((verb) => `${verb}Contact`)) },
    // May edit every field by hand, but run no action except rename.
    lee: { scope: 'w1', grants: new Set(['UpdateContact', 'FindContact', 'RenameContact']) },
  }
  const evidence = Layer.succeed(AccessEvidence, {
    resolve: (headers) =>
      Effect.sync(() => {
        const id = headers['x-actor'] ?? ''
        const found = people[id]
        return found && { actor: { id, scope: found.scope }, grants: found.grants }
      }),
  })
  return models('Crm', [Contact]).pipe(Layer.provide(evidence))
}

for (const [name, database] of databases) {
  const migrated = Layer.effectDiscard(Effect.orDie(createTables([Contact]))).pipe(
    Layer.provideMerge(database),
  )
  const slow = 30_000

  describe(name, () => {
    it.live(
      'changes the record in every form of `set`',
      () =>
        Effect.gen(function* () {
          const contact = yield* Contact.create({ ...sam, phone: '1' })
          const archived = yield* contact.archive()
          expect(archived).toEqual({
            ...contact,
            archived: true,
            revision: 2,
            updatedAt: archived.updatedAt,
          })
          const renamed = yield* archived.rename({ name: 'Kim' })
          expect(renamed).toMatchObject({ name: 'Kim', archived: true, revision: 3 })
          // An optional field may be left out, and then stays as it is.
          const reached = yield* renamed.reach({ email: 'kim@example.com' })
          expect(reached).toMatchObject({ email: 'kim@example.com', phone: '1', revision: 4 })
          const shouted = yield* reached.shout()
          expect(shouted).toMatchObject({ name: 'Kim!', revision: 5 })
          expect(yield* shouted.toggle()).toMatchObject({ archived: false, revision: 6 })

          // Records from every read carry the actions too.
          const [listed] = yield* Contact.list()
          const same = yield* listed!.nothing()
          expect(same).toEqual(listed)
          const found = yield* Contact.find(contact.id)
          const updated = yield* Contact.update(found, { name: 'Lou' })
          expect(yield* updated.toggle()).toMatchObject({ archived: true, revision: 8 })

          const { drizzle } = yield* Database
          const rows = yield* drizzle.select().from(Contact.definition.table)
          expect(rows).toMatchObject([{ name: 'Lou', archived: true, notes: 'archived' }])
        }).pipe(as('ana'), Effect.provide(setup()), Effect.provide(migrated)),
      slow,
    )

    it.live(
      'refuses a caller, revision or value that is not allowed, and changes nothing',
      () =>
        Effect.gen(function* () {
          const contact = yield* Contact.create(sam).pipe(as('ana'))
          const kim = yield* Contact.create({ name: 'Kim', email: 'kim@example.com' }).pipe(as('ana'))
          expect(yield* tagOf(contact.archive().pipe(as('nobody')))).toBe('AccessDenied')
          expect(yield* tagOf(contact.archive().pipe(as('lee')))).toBe('AccessDenied')
          expect(yield* tagOf(contact.archive().pipe(as('ben')))).toBe('NotFound')

          const rename = contact.rename as (input?: unknown) => ReturnType<typeof contact.rename>
          for (const bad of [
            undefined,
            null,
            {},
            { name: 'S' },
            { name: 'Sam', archived: true },
            { name: 'Sam', extra: 1 },
          ]) {
            expect(yield* tagOf(rename(bad).pipe(as('ana')))).toBe('InvalidInput')
          }
          const archive = contact.archive as (input?: unknown) => ReturnType<typeof contact.archive>
          expect(yield* tagOf(archive({ archived: false }).pipe(as('ana')))).toBe('InvalidInput')
          const taken = contact.reach({ email: 'kim@example.com' })
          expect(yield* tagOf(taken.pipe(as('ana')))).toBe('NotUnique')

          yield* kim.award().pipe(as('ana'))
          // `badge` is private, so the error says a value is taken and not which.
          const second = yield* contact.award().pipe(as('ana'), Effect.flip)
          expect(second).toMatchObject({ _tag: 'NotUnique', model: 'Contact', fields: [] })

          // The refused value belongs to a private field, so the error does not show it.
          const spilled = yield* contact.spill().pipe(as('ana'), Effect.flip)
          expect(spilled).toMatchObject({ _tag: 'InvalidChange', model: 'Contact', action: 'spill' })
          expect(JSON.stringify(spilled)).not.toMatch(/far too long|notes/)
          expect(yield* Contact.find(contact.id).pipe(as('ana'))).toEqual(contact)

          yield* contact.rename({ name: 'Sara' }).pipe(as('lee'))
          expect(yield* tagOf(contact.archive().pipe(as('ana')))).toBe('Conflict')
          expect(yield* Contact.find(contact.id).pipe(as('ana'))).toMatchObject({
            name: 'Sara',
            archived: false,
            revision: 2,
          })
        }).pipe(Effect.provide(setup()), Effect.provide(migrated)),
      slow,
    )
  })
}

it.live('gives plain records and a named reference', () =>
  Effect.gen(function* () {
    const contact = yield* Contact.create(sam)
    expect(Object.keys(contact)).not.toContain('archive')
    expect({ ...contact }).not.toHaveProperty('archive')
    expect(JSON.parse(JSON.stringify(contact))).toMatchObject(sam)
    const { archive } = contact
    expect(yield* archive()).toMatchObject({ archived: true })
    const { rename } = Contact
    expect(rename).toEqual({ model: 'Contact', operation: 'RenameContact' })
  }).pipe(
    as('ana'),
    Effect.provide(setup()),
    Effect.provide(Layer.effectDiscard(Effect.orDie(createTables([Contact])))),
    Effect.provide(databases[0]![1]),
  ),
)

const Base = model('Base', {
  title: text.min(2).editable(),
  done: boolean.default(false).readonly(),
})

it('infers what each action takes and returns', () => {
  type Found = Effect.Success<ReturnType<typeof Contact.find>>
  expectTypeOf<Parameters<Found['archive']>>().toEqualTypeOf<[]>()
  expectTypeOf<Parameters<Found['rename']>>().toEqualTypeOf<[input: { readonly name: string }]>()
  expectTypeOf<Parameters<Found['reach']>>().toEqualTypeOf<
    [input: { readonly email: string; readonly phone?: string }]
  >()
  type Archived = Effect.Success<ReturnType<Found['archive']>>
  expectTypeOf<Archived['archived']>().toEqualTypeOf<boolean>()
  expectTypeOf<Archived['rename']>().toEqualTypeOf<Found['rename']>()
  expectTypeOf<Found>().not.toHaveProperty('notes')
  type Fails<K extends 'shout' | 'rename'> = Effect.Error<ReturnType<Found[K]>>
  expectTypeOf<Extract<Fails<'shout'>, InvalidChange>>().toEqualTypeOf<InvalidChange>()
  expectTypeOf<Extract<Fails<'rename'>, InvalidChange>>().toEqualTypeOf<never>()
})

it('refuses actions that cannot work, in types and when declared', () => {
  // @ts-expect-error the model has no such field
  expect(() => Base.actions({ close: { set: { done: true, closed: true } } })).toThrow('Base.close')
  // @ts-expect-error wrong type
  expect(() => Base.actions({ close: { set: { done: 'yes' } } })).toThrow('Base.close')
  // @ts-expect-error callers may not set a readonly field
  expect(() => Base.actions({ close: { set: ['done'] } })).toThrow('may not set')
  // @ts-expect-error the model has no such field
  expect(() => Base.actions({ close: { set: ['closed'] } })).toThrow('lacks')
  // @ts-expect-error no such action property
  expect(() => Base.actions({ close: { set: { done: true }, approval: 'x' } })).toThrow('approval')
  // @ts-expect-error `set` is missing
  expect(() => Base.actions({ close: {} })).toThrow('needs `set`')
  expect(() => Base.actions({ close: { set: { title: 'x' } } })).toThrow('does not allow')
  expect(() => Base.actions({ close: { set: {} } })).toThrow('needs new values')
  expect(() => Base.actions({ close: { set: [] } })).toThrow('selects no fields')
  expect(() => Base.actions({ Close: { set: { done: true } } })).toThrow('camelCase')
  // @ts-expect-error a computed change must use the model's fields
  Base.actions({ close: { set: () => ({ closed: true }) } })
  // @ts-expect-error a computed change is synchronous
  Base.actions({ close: { set: async () => ({ done: true }) } })
})

it('refuses an action name that is already taken', () => {
  const close = { set: { done: true } } as const
  // @ts-expect-error built-in operation
  expect(() => Base.actions({ find: close })).toThrow('Base.find already')
  // @ts-expect-error field
  expect(() => Base.actions({ title: close })).toThrow('Base.title already')
  // @ts-expect-error system field
  expect(() => Base.actions({ revision: close })).toThrow('Base.revision already')
  // @ts-expect-error declared before
  expect(() => Base.actions({ close }).actions({ close })).toThrow('Base.close already')
  for (const key of ['then', 'toJSON', 'toString', 'constructor']) {
    expect(() => Base.actions({ [key]: close })).toThrow(`Base.${key} already`)
  }
})

it('refuses two operations that would share one grant', () => {
  const Deal = model('Deal', { title: text.editable() }).actions({
    createLine: { set: ['title'] },
  })
  const LineDeal = model('LineDeal', { title: text.editable() })
  expect(() => models('Shop', [Deal, LineDeal])).toThrow('CreateLineDeal')
})
