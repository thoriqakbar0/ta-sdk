import { AccessEvidence } from '@ta-sdk/core'
import {
  belongsTo,
  createTables,
  Database,
  expose,
  type Id,
  inspect,
  integer,
  itself,
  model,
  models,
  text,
} from '@ta-sdk/db'
import { describe, expect, it } from '@effect/vitest'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import * as Stream from 'effect/Stream'
import { as, databases, tagOf } from './databases.fixture.test.ts'

const Unit = model('Unit', {
  name: text.editable(),
  parent: belongsTo(itself).nullable().default(null).editable(),
  // A second tree that callers may not see, so it never decides what is below a unit.
  payer: belongsTo(itself).optional(),
}).actions({ bill: { input: ['parentId'], set: (_, { parentId }) => ({ payerId: parentId ?? undefined }) } })
const Project = model('Project', {
  title: text.editable(),
  cost: integer.default(0).editable(),
  unit: belongsTo(Unit).editable(),
  helper: belongsTo(Unit).nullable().default(null).editable(),
  sponsor: belongsTo(Unit).optional(),
}).recoverable()
const Folder = model('Folder', { name: text.editable(), in: belongsTo(itself).nullable().default(null).editable() }).recoverable()
const Paper = model('Paper', { title: text.editable(), folder: belongsTo(Folder).editable() })
const Hidden = model('Hidden', { name: text.editable(), above: belongsTo(itself).optional() })
const Twice = model('Twice', {
  name: text.editable(),
  first: belongsTo(itself).nullable().default(null).editable(),
  second: belongsTo(itself).nullable().default(null).editable(),
})
const Note = model('Note', {
  body: text.editable(),
  hidden: belongsTo(Hidden).nullable().default(null).editable(),
  twice: belongsTo(Twice).nullable().default(null).editable(),
})
const list = [Unit, Project, Folder, Paper, Hidden, Twice, Note]

/** How often access was checked, which is how many reads there were. */
let reads = 0
const all = list.flatMap(({ definition }) => definition.operations)
const evidence = Layer.succeed(AccessEvidence, {
  resolve: (headers) =>
    Effect.sync(() => {
      reads += 1
      const id = headers['x-actor'] ?? ''
      const missing: Record<string, string> = { lee: 'ListUnit', kim: 'ListProject' }
      return {
        actor: { id, scope: id === 'ben' ? 'other' : 'team' },
        grants: new Set(all.filter((operation) => operation !== missing[id])),
      }
    }),
})
const app = models('Org', list).pipe(Layer.provide(evidence))
const titles = (records: ReadonlyArray<{ readonly title: string }>) => records.map(({ title }) => title).join(' ')

/** Group > Nordics > Norway > Bergen, and Group > Finance, each with one project. */
const organisation = Effect.gen(function* () {
  const add = Effect.fnUntraced(function* (name: string, cost: number, parentId: Id<typeof Unit> | null) {
    const unit = yield* Unit.create({ name, parentId })
    return { unit, project: yield* Project.create({ title: name, cost, unitId: unit.id }) }
  })
  const group = yield* add('Group', 1, null)
  const nordics = yield* add('Nordics', 2, group.unit.id)
  const norway = yield* add('Norway', 3, nordics.unit.id)
  const bergen = yield* add('Bergen', 4, norway.unit.id)
  const finance = yield* add('Finance', 5, group.unit.id)
  return { group, nordics, norway, bergen, finance }
})
const under = (id: Id<typeof Unit>) => Project.where({ unitId: { within: id } })

for (const [name, database] of databases) {
  const migrated = Layer.effectDiscard(Effect.orDie(createTables(list))).pipe(Layer.provideMerge(database))
  const run = <A, E>(body: Effect.Effect<A, E, any>) =>
    body.pipe(as('ana'), Effect.provide(app), Effect.provide(migrated)) as Effect.Effect<A, E>
  const slow = 30_000

  describe(name, () => {
    it.live(
      'finds what belongs to a record or to any below it, in every read, with one read',
      () =>
        run(
          Effect.gen(function* () {
            const { group, nordics, norway, bergen, finance } = yield* organisation
            expect(titles(yield* under(group.unit.id).list())).toBe('Group Nordics Norway Bergen Finance')
            expect(titles(yield* under(bergen.unit.id).list())).toBe('Bergen')
            reads = 0
            expect(titles(yield* under(nordics.unit.id).list())).toBe('Nordics Norway Bergen')
            expect(yield* under(nordics.unit.id).count()).toBe(3)
            expect(reads).toBe(2)

            const query = under(nordics.unit.id).orderBy({ cost: 'desc' })
            expect(yield* query.exists()).toBe(true)
            expect((yield* query.first()).title).toBe('Bergen')
            expect((yield* query.find(norway.project.id)).title).toBe('Norway')
            expect(yield* tagOf(query.find(finance.project.id))).toBe('NotFound')
            const first = yield* query.paginate({ limit: 2 })
            const second = yield* query.paginate({ limit: 2, after: first.nextCursor! })
            expect([titles(first.items), titles(second.items)]).toEqual(['Bergen Norway', 'Nordics'])
            expect(yield* Stream.runCount(query.stream())).toBe(3)
            expect(titles(yield* query.where({ cost: { min: 3 }, unitId: { not: bergen.unit.id } }).list())).toBe('Norway')
            // Two branches at once keep what is in both.
            expect(titles(yield* query.where({ unitId: { within: norway.unit.id } }).list())).toBe('Bergen Norway')

            // Each link has its own answer, and an empty one is in no branch.
            yield* Project.update(finance.project, { helperId: bergen.unit.id })
            expect(titles(yield* Project.where({ helperId: { within: nordics.unit.id } }).list())).toBe('Finance')
            const loaded = yield* Unit.with({ projects: Project.by('unit').where({ unitId: { within: norway.unit.id } }) }).list()
            expect(loaded.map(({ projects }) => titles(projects.items))).toEqual(['', '', 'Norway', 'Bergen', ''])

            // It follows a move at once, and never the private tree.
            yield* finance.unit.bill({ parentId: nordics.unit.id })
            expect(yield* under(nordics.unit.id).count()).toBe(3)
            yield* Unit.update(norway.unit, { parentId: finance.unit.id })
            expect(titles(yield* under(nordics.unit.id).list())).toBe('Nordics')
            expect(titles(yield* under(finance.unit.id).list())).toBe('Norway Bergen Finance')
          }),
        ),
      slow,
    )

    it.live(
      'needs the grant to list the other model, because the answer tells about its tree',
      () =>
        run(
          Effect.gen(function* () {
            const { nordics, bergen } = yield* organisation
            const query = under(nordics.unit.id)
            const denied = { _tag: 'AccessDenied', operation: 'ListUnit' }
            const ends: ReadonlyArray<Effect.Effect<unknown, unknown, any>> = [
              query.list(),
              query.paginate(),
              query.first(),
              query.count(),
              query.exists(),
              query.find(bergen.project.id),
              Stream.runCollect(query.stream()),
              // Also when nothing could match.
              under('unit_none').count(),
              Project.deleted.where({ unitId: { within: nordics.unit.id } }).list(),
            ]
            for (const end of ends) expect(yield* Effect.flip(end.pipe(as('lee')))).toMatchObject(denied)
            // The rest of the model still needs only its own grant.
            expect(yield* Project.where({ unitId: nordics.unit.id }).count().pipe(as('lee'))).toBe(1)
            expect(yield* Effect.flip(query.list().pipe(as('kim')))).toMatchObject({ operation: 'ListProject' })

            const [count] = expose(Project, ['count'])
            const input = { where: { unitId: { within: nordics.unit.id } } }
            expect(yield* count!.run(input)).toEqual({ count: 3 })
            expect(yield* Effect.flip(count!.run(input).pipe(as('lee')))).toMatchObject(denied)
          }),
        ),
      slow,
    )

    it.live(
      'reveals nothing about a record of another workspace',
      () =>
        run(
          Effect.gen(function* () {
            const { group, nordics } = yield* organisation
            const theirs = yield* Unit.create({ name: 'Theirs' }).pipe(as('ben'))
            yield* Project.create({ title: 'Secret', unitId: theirs.id }).pipe(as('ben'))
            for (const id of [theirs.id, 'unit_none'] as const) {
              expect(yield* under(id).list()).toEqual([])
              expect(yield* under(id).count()).toBe(0)
            }
            expect(yield* under(group.unit.id).list().pipe(as('ben'))).toEqual([])
            expect(yield* under(nordics.unit.id).count().pipe(as('ben'))).toBe(0)
          }),
        ),
      slow,
    )

    it.live(
      'goes past a deleted record to what is below it',
      () =>
        run(
          Effect.gen(function* () {
            const top = yield* Folder.create({ name: 'Top' })
            const middle = yield* Folder.create({ name: 'Middle', inId: top.id })
            const low = yield* Folder.create({ name: 'Low', inId: middle.id })
            for (const folder of [top, middle, low]) yield* Paper.create({ title: folder.name, folderId: folder.id })
            yield* Folder.delete(middle)
            // The paper of the deleted folder is itself still there.
            expect(titles(yield* Paper.where({ folderId: { within: top.id } }).list())).toBe('Top Middle Low')
            expect(titles(yield* Paper.where({ folderId: { within: middle.id } }).list())).toBe('Middle Low')
          }),
        ),
      slow,
    )

    it.live(
      'refuses a branch where there is no one tree that callers see',
      () =>
        run(
          Effect.gen(function* () {
            // @ts-expect-error The tree of `Hidden` is private.
            expect(yield* tagOf(Note.where({ hiddenId: { within: 'hidden_1' } }).list())).toBe('InvalidInput')
            // @ts-expect-error `Twice` has two trees, so this could mean either.
            expect(yield* tagOf(Note.where({ twiceId: { within: 'twice_1' } }).list())).toBe('InvalidInput')
            // @ts-expect-error A project is not a unit.
            expect(yield* tagOf(Project.where({ unitId: { within: 'project_1' } }).list())).toBe('InvalidInput')
            // @ts-expect-error Callers may not read this link.
            expect(yield* tagOf(Project.where({ sponsorId: { within: 'unit_1' } }).list())).toBe('InvalidInput')
          }),
        ),
      slow,
    )

    it.live(
      'is quick in a tree of ten thousand',
      () =>
        run(
          Effect.gen(function* () {
            const top = yield* Unit.create({ name: 'Top' })
            yield* Project.create({ title: 'x', unitId: top.id })
            const { execute } = yield* Database
            const numbers = 'with recursive n(i) as (select 2 union all select i + 1 from n where i < 10000)'
            // Ten below each, and the first nineteen below the top.
            yield* execute(`${numbers} insert into unit (id, scope, revision, createdAt, updatedAt, name, parentId)
              select 'unit_' || i, scope, 1, createdAt, updatedAt, 'u' || i,
                case when i < 20 then '${top.id}' else 'unit_' || (i / 10) end from unit, n`)
            yield* execute(`insert into project (id, scope, revision, createdAt, updatedAt, title, cost, unitId)
              select 'project_' || unit.id, unit.scope, 1, unit.createdAt, unit.updatedAt, unit.name, 1, unit.id
              from unit where unit.id <> '${top.id}'`)
            const started = performance.now()
            expect(yield* under(top.id).count()).toBe(yield* Project.where({}).count())
            expect(performance.now() - started).toBeLessThan(5000)
          }),
        ),
      slow,
    )
  })
}

it('tells agents what a branch finds and which grant it needs', () => {
  const [found] = expose(Project, ['list'])
  expect(found!.description).toContain(
    '`unitId: { within: id }` finds what points to that Unit or to any below it, and also needs the grant ListUnit.',
  )
  expect(found!.description).not.toContain('sponsorId')
  const [notes] = expose(Note, ['list'])
  expect(notes!.description).not.toContain('within')
  expect(JSON.stringify(notes!.input)).not.toContain('"within"')
})

it('says in inspect which other grant a branch needs', () => {
  const { list, find, 'deleted.count': gone } = inspect(Project).operations
  // `sponsor` is private, and `helper` points into the same tree.
  const needs = { unitId: 'ListUnit', helperId: 'ListUnit' }
  expect(list!.withinNeeds).toEqual(needs)
  expect(gone!.withinNeeds).toEqual(needs)
  expect(find!).not.toHaveProperty('withinNeeds')
  expect(String(inspect(Project))).toContain(
    '  also     the grant ListUnit for within on unitId, the grant ListUnit for within on helperId',
  )
  // A tree of its own needs no other grant, and `Note` points to models without one tree.
  for (const model of [Unit, Note]) expect(String(inspect(model))).not.toContain('  also ')
})
