import { AccessEvidence } from '@ta-sdk/core'
import {
  belongsTo,
  createTables,
  expose,
  type Id,
  itself,
  model,
  models,
  text,
  type UnderItself,
} from '@ta-sdk/db'
import { describe, expect, expectTypeOf, it } from '@effect/vitest'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import { as, databases, tagOf } from './databases.fixture.test.ts'

const Unit = model('Unit', {
  name: text.editable(),
  parent: belongsTo(itself).nullable().default(null).editable(),
  // A second tree over the same records, which callers may not see.
  payer: belongsTo(itself).optional(),
}).actions({
  move: { set: ['parentId'] },
  detach: { set: { parentId: null } },
  bill: { input: ['parentId'], set: (_, { parentId }) => ({ payerId: parentId ?? undefined }) },
})
const Page = model('Page', { title: text.editable(), under: belongsTo(itself).optional().editable() }).recoverable()
// Named like words the tree queries use.
const Line = model('Line', { parent: belongsTo(itself).nullable().default(null).editable() })
const Level = model('Level', { parent: belongsTo(itself).nullable().default(null).editable() })
const list = [Unit, Page, Line, Level]

const evidence = Layer.succeed(AccessEvidence, {
  resolve: (headers) =>
    Effect.succeed({
      actor: { id: headers['x-actor'] ?? '' },
      grants: new Set(list.flatMap(({ definition }) => definition.operations)),
    }),
})
const app = models('Org', list).pipe(Layer.provide(evidence))

/** A chain of units, each under the one before. */
const chain = Effect.fnUntraced(function* (...names: ReadonlyArray<string>) {
  const made = [yield* Unit.create({ name: names[0]! })]
  for (const name of names.slice(1)) made.push(yield* Unit.create({ name, parentId: made.at(-1)!.id }))
  return made
})
const namesOf = (units: ReadonlyArray<{ readonly name: string }>) => units.map(({ name }) => name).toSorted()

for (const [name, database] of databases) {
  const migrated = Layer.effectDiscard(Effect.orDie(createTables(list))).pipe(Layer.provideMerge(database))
  const run = <A, E>(body: Effect.Effect<A, E, any>) =>
    body.pipe(as('ana'), Effect.provide(app), Effect.provide(migrated)) as Effect.Effect<A, E>
  const slow = 30_000

  describe(name, () => {
    it.live(
      'works for any model name',
      () =>
        run(
          Effect.gen(function* () {
            const top = yield* Line.create({})
            const low = yield* Line.update(yield* Line.create({}), { parentId: top.id })
            expect(yield* Line.where({ parentId: { within: top.id } }).count()).toBe(1)
            expect(yield* tagOf(Line.update(top, { parentId: low.id }))).toBe('UnderItself')

            const high = yield* Level.create({})
            const deep = yield* Level.update(yield* Level.create({}), { parentId: high.id })
            expect(yield* Level.where({ parentId: { within: high.id } }).count()).toBe(1)
            expect(yield* tagOf(Level.update(high, { parentId: deep.id }))).toBe('UnderItself')
          }),
        ),
      slow,
    )
    it.live(
      'links to a record of its own model like to any other',
      () =>
        run(
          Effect.gen(function* () {
            const [group, nordics] = yield* chain('Group', 'Nordics')
            expect([group!.parentId, nordics!.parentId]).toEqual([null, group!.id])

            const missing = { _tag: 'MissingReference', model: 'Unit', field: 'parentId' }
            const theirs = yield* Unit.create({ name: 'Other' }).pipe(as('ben'))
            for (const parentId of [theirs.id, 'unit_none'] as const) {
              expect(yield* Effect.flip(Unit.create({ name: 'Lost', parentId }))).toMatchObject(missing)
              expect(yield* Effect.flip(Unit.update(nordics!, { parentId }))).toMatchObject(missing)
            }
            expect(yield* tagOf(Unit.create({ name: 'Lost', parentId: 'page_1' as never }))).toBe('InvalidInput')
            expect(yield* Effect.flip(Unit.delete(group!))).toMatchObject({ _tag: 'StillReferenced', by: ['Unit'] })

            const loaded = yield* Unit.with({ parent: Unit, children: Unit.by('parent') }).orderBy({ name: 'asc' }).list()
            expect(loaded.map(({ name, parent, children }) => [name, parent?.name, namesOf(children.items)])).toEqual([
              ['Group', undefined, ['Nordics']],
              ['Nordics', 'Group', []],
            ])
            yield* Unit.delete(nordics!)
            yield* Unit.delete(group!)
          }),
        ),
      slow,
    )

    it.live(
      'never lets a record end up under itself',
      () =>
        run(
          Effect.gen(function* () {
            const [group, nordics, norway, bergen] = yield* chain('Group', 'Nordics', 'Norway', 'Bergen')
            const refusal = { _tag: 'UnderItself', model: 'Unit', field: 'parentId' }
            for (const under of [group!, nordics!, bergen!]) {
              expect(yield* Effect.flip(Unit.update(group!, { parentId: under.id }))).toMatchObject(refusal)
            }
            expect(yield* Effect.flip(nordics!.move({ parentId: bergen!.id }))).toMatchObject(refusal)
            expect(yield* Unit.find(group!.id)).toEqual(group)
            expect(yield* Unit.find(nordics!.id)).toEqual(nordics)

            // Out of the way first, and then the same move is fine.
            const moved = yield* bergen!.move({ parentId: group!.id })
            expect((yield* norway!.move({ parentId: moved.id })).parentId).toBe(bergen!.id)
            // Sending the parent a record already has is no move at all.
            expect((yield* Unit.update(nordics!, { name: 'North', parentId: group!.id })).name).toBe('North')

            // The two trees are apart, and the private one does not name its field.
            const billed = yield* group!.bill({ parentId: bergen!.id })
            const refused = yield* Effect.flip(moved.bill({ parentId: billed.id }))
            expect(refused).toMatchObject({ _tag: 'UnderItself', model: 'Unit' })
            expect(refused).not.toHaveProperty('field')
          }),
        ),
      slow,
    )

    it.live(
      'lets only one of two moves through that together would make a circle',
      () =>
        run(
          Effect.gen(function* () {
            for (let round = 0; round < 5; round++) {
              const [one, other] = [yield* Unit.create({ name: 'One' }), yield* Unit.create({ name: 'Other' })]
              const moves = [one.move({ parentId: other.id }), other.move({ parentId: one.id })]
              const ends = yield* Effect.all(moves.map(Effect.result), { concurrency: 'unbounded' })
              expect(ends.map((end) => (end._tag === 'Failure' ? end.failure._tag : 'moved')).toSorted()).toEqual([
                'UnderItself',
                'moved',
              ])
            }
          }),
        ),
      slow,
    )

    it.live(
      'finds everything below a record, however deep',
      () =>
        run(
          Effect.gen(function* () {
            const [group, nordics, , bergen] = yield* chain('Group', 'Nordics', 'Norway', 'Bergen')
            yield* Unit.create({ name: 'Sweden', parentId: nordics!.id })
            yield* Unit.create({ name: 'Finance', parentId: group!.id })
            const below = (id: Id<typeof Unit>) => Unit.where({ parentId: { within: id } })

            expect(namesOf(yield* below(group!.id).list())).toEqual(['Bergen', 'Finance', 'Norway', 'Nordics', 'Sweden'].toSorted())
            expect(namesOf(yield* below(nordics!.id).list())).toEqual(['Bergen', 'Norway', 'Sweden'])
            expect(yield* below(bergen!.id).list()).toEqual([])
            expect(yield* below(nordics!.id).where({ name: { not: 'Sweden' } }).count()).toBe(2)
            const first = yield* below(group!.id).orderBy({ name: 'asc' }).paginate({ limit: 3 })
            const second = yield* below(group!.id).orderBy({ name: 'asc' }).paginate({ limit: 3, after: first.nextCursor! })
            expect([...first.items, ...second.items].map(({ name }) => name)).toEqual(['Bergen', 'Finance', 'Nordics', 'Norway', 'Sweden'])
            // Somebody else's tree looks the same as one that is not there.
            expect(yield* below(group!.id).list().pipe(as('ben'))).toEqual([])
            expect(yield* tagOf(Unit.where({ name: { within: 'x' } as never }).list())).toBe('InvalidInput')
            expect(yield* tagOf(Unit.where({ parentId: { within: 'page_1' as never } }).list())).toBe('InvalidInput')

            // Sixty levels, one under the other.
            const deep = yield* chain(...Array.from({ length: 60 }, (_, at) => `Level ${at}`))
            expect(yield* below(deep[0]!.id).count()).toBe(59)
            expect(yield* tagOf(Unit.update(deep[0]!, { parentId: deep.at(-1)!.id }))).toBe('UnderItself')
          }),
        ),
      slow,
    )

    it.live(
      'keeps the tree of a recoverable model whole',
      () =>
        run(
          Effect.gen(function* () {
            const top = yield* Page.create({ title: 'Top' })
            const middle = yield* Page.create({ title: 'Middle', underId: top.id })
            const low = yield* Page.create({ title: 'Low', underId: middle.id })
            yield* Page.delete(middle)
            expect((yield* Page.where({ underId: { within: top.id } }).list()).map(({ title }) => title)).toEqual(['Low'])
            expect(yield* tagOf(Page.create({ title: 'New', underId: middle.id }))).toBe('MissingReference')
            // A deleted record in between can come back, so it still counts.
            expect(yield* tagOf(Page.update(top, { underId: low.id }))).toBe('UnderItself')
            const gone = yield* Page.deleted.find(middle.id)
            expect(yield* tagOf(Page.forceDelete(gone))).toBe('StillReferenced')
            expect((yield* Page.restore(gone)).underId).toBe(top.id)
          }),
        ),
      slow,
    )
  })
}

it('tells agents and pages that the link is to the same model', () => {
  const [find, update] = expose(Unit, ['list', 'update'])
  expect(find!.description).toContain('`parentId: { within: id }` finds everything below that record')
  expect(find!.description).not.toContain('payerId')
  expect(find!.outline?.fields['parentId']).toEqual({ type: 'id', nullable: true, of: 'Unit' })
  expect(JSON.stringify(find!.input)).toContain('"within"')
  expect(update!.failures.map(({ code }) => code)).toContain('UnderItself')
  const [create] = expose(Unit, ['create'])
  expect(create!.failures.map(({ code }) => code)).not.toContain('UnderItself')
})

it('refuses a link to itself that could never work', () => {
  expect(() => model('Unit', { parent: belongsTo(itself).editable() })).toThrow('Add .nullable()')
  expect(() =>
    model('Unit', { parent: belongsTo(itself).nullable().editable() }).actions({
      move: { input: { to: belongsTo(itself) }, set: () => ({}) },
    }),
  ).toThrow("input: ['parentId']")
})

it('types the link as an ID of the same model', () => {
  const plain = model('Plain', { name: text.editable() })
  const typesOnly = () => {
    expectTypeOf(Unit.create).parameter(0).toEqualTypeOf<{ readonly name: string; readonly parentId?: Id<typeof Unit> | null }>()
    const moved = Unit.update('unit_1', { parentId: 'unit_2' }, { revision: 1 })
    expectTypeOf<Extract<Effect.Error<typeof moved>, { _tag: 'UnderItself' }>>().toEqualTypeOf<UnderItself>()
    const renamed = plain.update('plain_1', { name: 'x' }, { revision: 1 })
    expectTypeOf<Extract<Effect.Error<typeof renamed>, { _tag: 'UnderItself' }>>().toEqualTypeOf<never>()
    // @ts-expect-error A page is not a unit.
    void Unit.create({ name: 'x', parentId: 'page_1' })
    // @ts-expect-error Only a link to the same model has records below it.
    void Unit.where({ name: { within: 'x' } })
  }
  expect(typesOnly).toBeTypeOf('function')
})
