import { belongsTo, count, Database, inspect, itself, model, models, sum, text } from '@ta-sdk/db'
import { D1 } from '@ta-sdk/db/d1'
import { describe, expect, expectTypeOf, it } from '@effect/vitest'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import * as Stream from 'effect/Stream'
import {
  appOn,
  greta,
  manages,
  organisation,
  Paper,
  Project,
  Shelf,
  Tag,
  Unit,
} from './branches.fixture.test.ts'
import { as, databases, tagOf } from './databases.fixture.test.ts'
import { localD1 } from './local-d1.fixture.test.ts'

const slow = 60_000
const titles = (records: ReadonlyArray<{ readonly title: string }>) => records.map(({ title }) => title).join(', ')
const names = (records: ReadonlyArray<{ readonly name: string }>) => records.map(({ name }) => name).join(' ')
type Record = { readonly id: string; readonly revision: number }

/** Runs one operation on one record. A read of many asks only for that record. */
const attempts: { readonly [operation: string]: (model: any, record: Record) => Effect.Effect<unknown, any, any> } = {
  create: (model, { id }) => {
    if (model === Unit) return Unit.create({ name: 'x', parentId: id as never })
    return model.create({ title: 'x', unitId: id, ...(model === Paper ? { payerId: id } : {}) })
  },
  update: (model, { id, revision }) => model.update(id, {}, { revision }),
  delete: (model, { id, revision }) => model.delete(id, { revision }),
  restore: (model, { id, revision }) => model.restore(id, { revision }),
  forceDelete: (model, { id, revision }) => model.forceDelete(id, { revision }),
  find: (model, { id }) => model.find(id),
  list: (model, { id }) => model.where({ id }).list(),
  paginate: (model, { id }) => model.where({ id }).paginate(),
  stream: (model, { id }) => Stream.runCollect(model.where({ id }).stream()),
  first: (model, { id }) => model.where({ id }).first(),
  count: (model, { id }) => model.where({ id }).count(),
  exists: (model, { id }) => model.where({ id }).exists(),
  aggregate: (model, { id }) => model.aggregate({ all: count({ where: { id } }), of: sum('revision', { where: { id } }) }),
}
const reads = ['find', 'list', 'paginate', 'stream', 'first', 'count', 'exists', 'aggregate']
/** Each change of the models here. A new operation is in neither list, and so fails the test. */
const changes = ['create', 'update', 'delete', 'restore', 'forceDelete', 'rename', 'finish']

for (const [name, database] of databases) {
  const run = <A, E>(body: Effect.Effect<A, E, any>) =>
    body.pipe(as('greta'), Effect.provide(appOn(database))) as Effect.Effect<A, E>

  describe(name, () => {
    it.live(
      'answers for a record outside the branch as for one that never existed, in every operation',
      () =>
        run(
          Effect.gen(function* () {
            const { berlin, europe, shop, london, inBerlin, inShop, inLondon } = yield* organisation
            manages(berlin.id)
            /** One more record there, so that each change has its own. */
            const fresh = Effect.fnUntraced(function* (model: any, unitId: string, isDeleted: boolean) {
              const place = model === Unit ? { name: 'new', parentId: unitId } : { title: 'new', unitId }
              const made: Record = yield* model.create(model === Paper ? { ...place, payerId: europe.id } : place)
              if (!isDeleted) return made
              yield* model.delete(made)
              return { id: made.id, revision: made.revision + 1 }
            }, as('ana'))
            for (const [model, kind] of [[Unit, 'unit'], [Project, 'project'], [Paper, 'paper']] as const) {
              const sample: object = yield* (model as any).first().pipe(as('ana'))
              for (const operation of Object.keys(inspect(model).operations)) {
                const key = operation.replace('deleted.', '')
                const isDeleted = key !== operation || key === 'restore'
                const at = `${model.definition.name}.${operation}`
                expect([at, reads.includes(key) || changes.includes(key)]).toEqual([at, true])
                const act = (record: Record) => {
                  const from: any = key === operation ? model : (model as any).deleted
                  const attempt = attempts[key]
                  if (attempt) return attempt(from, record)
                  // An action is a method of any record, also of one made by hand.
                  const made = Object.assign(Object.create(Object.getPrototypeOf(sample)), record)
                  return made[key](key === 'rename' ? { name: 'x' } : {})
                }
                const answer = (record: Record) => Effect.map(Effect.result(act(record)), (found) => JSON.stringify(found))
                const pick = (from: typeof inLondon) => {
                  if (key === 'create') return from.unit
                  return isDeleted ? from.gone : from[kind]
                }
                const outside = yield* answer(pick(inLondon))
                const unknownId = key === 'create' ? 'unit_none' : `${kind}_none`
                if (changes.includes(key)) {
                  for (const { id } of [berlin, shop]) {
                    const inside = yield* answer(key === 'create' ? { id, revision: 1 } : yield* fresh(model, id, isDeleted))
                    expect([at, inside]).toEqual([at, expect.stringContaining('"_tag":"Success"')])
                  }
                  // An old revision tells no more than the right one, and nothing is changed.
                  const { revision } = pick(inLondon)
                  const old = yield* answer({ ...pick(inLondon), revision: revision + 7 })
                  expect([at, old]).toEqual([at, yield* answer({ id: unknownId, revision: revision + 7 })])
                  const from = isDeleted ? Project.deleted : key === 'create' ? Unit : model
                  const kept = yield* (from as any).where({ id: pick(inLondon).id }).list().pipe(as('ana'))
                  expect([at, kept]).toMatchObject([at, [{ ...pick(inLondon) }]])
                  if (key === 'create' && model !== Unit) {
                    expect(yield* (model as any).where({ unitId: london.id }).count().pipe(as('ana'))).toBe(1)
                  }
                } else {
                  for (const record of [pick(inBerlin), pick(inShop)]) {
                    const inside = yield* answer(record)
                    expect([at, inside]).toEqual([at, expect.stringContaining('"_tag":"Success"')])
                    expect([at, inside === outside]).toEqual([at, false])
                  }
                }
                const unknown = yield* answer({ id: unknownId, revision: 1 })
                expect([at, outside]).toEqual([at, unknown])
                if (changes.includes(key)) {
                  const refusal = key === 'create' ? '"MissingReference"' : '"NotFound"'
                  expect([at, outside]).toEqual([at, expect.stringContaining(refusal)])
                }
              }
            }
          }),
        ),
      slow,
    )

    it.live(
      'reads only the branch and everything below it, in every list, number, search and page',
      () =>
        run(
          Effect.gen(function* () {
            const { berlin, shop, london, inLondon } = yield* organisation
            manages(berlin.id)
            expect(names(yield* Unit.list())).toBe('Berlin Shop')
            expect(titles(yield* Project.list())).toBe('Berlin project, Shop project')
            expect(titles(yield* Project.deleted.list())).toBe('Berlin gone, Shop gone')
            expect(yield* Project.count()).toBe(2)
            expect(yield* Project.aggregate({ all: count(), cost: sum('cost') })).toEqual({ all: 2, cost: 11 })
            expect(titles(yield* Project.where({ title: { contains: 'project' } }).list())).toBe('Berlin project, Shop project')
            expect(yield* Project.where({ title: { contains: 'London' } }).exists()).toBe(false)
            expect(yield* Project.where({ unitId: london.id }).count()).toBe(0)
            expect((yield* Project.orderBy({ cost: 'desc' }).first()).title).toBe('Shop project')
            expect(yield* Stream.runCount(Project.stream())).toBe(2)
            const first = yield* Project.paginate({ limit: 1 })
            const second = yield* Project.paginate({ limit: 1, after: first.nextCursor! })
            expect([titles(second.items), second.hasMore, second.nextCursor]).toEqual(['Shop project', false, null])

            // Related records keep to it as well, in both directions.
            const units = yield* Unit.with({ projects: Project.by('unit'), children: Unit }, { limit: 1 }).list()
            expect(units.map((unit) => [unit.name, titles(unit.projects.items), names(unit.children.items)])).toEqual([
              ['Berlin', 'Berlin project', 'Shop'],
              ['Shop', 'Shop project', ''],
            ])
            expect(units.map(({ projects }) => projects.hasMore)).toEqual([false, false])
            // Berlin hangs below a unit she does not see, and the paper of Berlin is paid by one.
            expect((yield* Unit.with({ parent: Unit }).list()).map(({ parent }) => parent?.name)).toEqual([undefined, 'Berlin'])
            const [paper] = yield* Paper.with({ payer: Unit, unit: Unit }).list()
            expect([paper!.payer, paper!.unit?.name]).toEqual([null, 'Berlin'])
            expectTypeOf(paper!.payer).toEqualTypeOf<Effect.Success<ReturnType<typeof Unit.find>> | null>()

            // The same record counts once in branches that overlap.
            manages(shop.id, berlin.id, shop.id)
            expect(yield* Project.count()).toBe(2)
            manages(shop.id, london.id)
            expect(titles(yield* Project.list())).toBe('Shop project, London project')
            expect((yield* Project.find(inLondon.project.id)).title).toBe('London project')

            // Everybody else sees all of it.
            expect(yield* Project.count().pipe(as('ana'))).toBe(3)
            expect(yield* Unit.count().pipe(as('ana'))).toBe(5)
          }),
        ),
      slow,
    )

    it.live(
      'never tells with `within` that a hidden record is there, or what stands above another',
      () =>
        run(
          Effect.gen(function* () {
            const { group, europe, berlin, shop, london, inBerlin, inLondon, inShop } = yield* organisation
            manages(berlin.id)
            const hidden = [group.id, europe.id, london.id, 'unit_none'] as const
            for (const id of hidden) {
              const where = { unitId: { within: id } }
              expect(yield* Project.where(where).count()).toBe(0)
              expect(yield* Project.where(where).list()).toEqual([])
              expect(yield* Project.deleted.where(where).count()).toBe(0)
              expect(yield* Unit.where({ parentId: { within: id } }).count()).toBe(0)
              expect(yield* Project.aggregate({ of: count({ where }), all: count() })).toEqual({ of: 0, all: 2 })
              expect(yield* Project.where(where).paginate()).toEqual({ items: [], hasMore: false, nextCursor: null })
            }
            expect(yield* Project.where({ unitId: { within: berlin.id } }).count()).toBe(2)
            expect(yield* Project.where({ unitId: { within: shop.id } }).count()).toBe(1)
            expect(names(yield* Unit.where({ parentId: { within: berlin.id } }).list())).toBe('Shop')
            // The unit above still finds them for whoever sees it.
            expect(yield* Project.where({ unitId: { within: europe.id } }).count().pipe(as('ana'))).toBe(3)

            // One tree can pass through what another tree hides: Berlin's project, London's, and the shop's.
            yield* Project.update(inLondon.project, { afterId: inBerlin.project.id }).pipe(as('ana'))
            yield* Project.update(inShop.project, { afterId: inLondon.project.id }).pipe(as('ana'))
            const after = Project.where({ afterId: { within: inBerlin.project.id } })
            expect(yield* after.count().pipe(as('ana'))).toBe(2)
            expect(yield* after.count()).toBe(0)
          }),
        ),
      slow,
    )

    it.live(
      'closes a model that says nothing about branches, also as a filter',
      () =>
        run(
          Effect.gen(function* () {
            const { berlin, inBerlin } = yield* organisation
            const [tag, shelf] = yield* Effect.all([Tag.create({ name: 'Red' }), Shelf.create({ name: 'Top' })]).pipe(as('ana'))
            yield* Project.update(inBerlin.project, { tagId: tag.id, shelfId: shelf.id }).pipe(as('ana'))
            manages(berlin.id)
            expect(yield* tagOf(Tag.list())).toBe('AccessDenied')
            expect(yield* tagOf(Tag.find(tag.id))).toBe('AccessDenied')
            expect(yield* tagOf(Project.with({ tag: Tag }).list())).toBe('AccessDenied')
            const byTag = Project.where({ tagId: { within: tag.id } })
            expect([yield* byTag.count(), yield* byTag.count().pipe(as('ana'))]).toEqual([0, 1])
            // A branch of one tree is nothing in another.
            const byShelf = Project.where({ shelfId: { within: shelf.id }, unitId: { within: berlin.id } })
            expect([yield* byShelf.count(), yield* byShelf.count().pipe(as('ana'))]).toEqual([0, 1])
            expect(yield* Shelf.list()).toEqual([])

            // Together with a small role for the whole workspace it opens.
            greta.grants = new Set(['ListTag'])
            expect(names(yield* Tag.list())).toBe('Red')
            expect((yield* Project.with({ tag: Tag }).list()).map(({ tag }) => tag?.name)).toEqual(['Red', undefined])
          }),
        ),
      slow,
    )

    it.live(
      'follows the tree and the role from the next call on',
      () =>
        run(
          Effect.gen(function* () {
            const { berlin, shop, london, inShop } = yield* organisation
            manages(berlin.id)
            const { nextCursor } = yield* Project.paginate({ limit: 1 })
            const next = Project.paginate({ limit: 1, after: nextCursor! })
            expect(titles((yield* next).items)).toBe('Shop project')
            manages(berlin.id, london.id)
            expect(yield* tagOf(next)).toBe('InvalidInput')
            expect(yield* tagOf(next.pipe(as('ana')))).toBe('InvalidInput')
            // The same branches in another order are the same.
            const { nextCursor: both } = yield* Project.paginate({ limit: 1 })
            manages(london.id, berlin.id)
            expect(titles((yield* Project.paginate({ limit: 1, after: both! })).items)).toBe('Shop project')

            manages(berlin.id)
            yield* Unit.update(shop, { parentId: london.id }).pipe(as('ana'))
            expect(titles(yield* Project.list())).toBe('Berlin project')
            expect(yield* tagOf(Project.find(inShop.project.id))).toBe('NotFound')

            // A branch that is not there, that another workspace has, or none at all covers nothing.
            const theirs = yield* Unit.create({ name: 'Theirs' }).pipe(as('ben'))
            yield* Project.create({ title: 'Secret', unitId: theirs.id }).pipe(as('ben'))
            for (const id of [theirs.id, 'unit_none', '', "' or 1 --"]) {
              manages(id)
              expect([yield* Project.list(), yield* Unit.count()]).toEqual([[], 0])
              expect(yield* tagOf(Unit.find(theirs.id))).toBe('NotFound')
            }
            manages()
            expect(yield* tagOf(Project.list())).toBe('AccessDenied')
          }),
        ),
      slow,
    )

    it.live(
      'needs each grant in the branch where it reads',
      () =>
        run(
          Effect.gen(function* () {
            const { berlin, london } = yield* organisation
            greta.grants = new Set()
            greta.branches = [
              { within: berlin.id, grants: new Set(['ListProject']) },
              { within: london.id, grants: new Set(['ListProject', 'ListUnit']) },
            ]
            expect(yield* Project.count()).toBe(3)
            expect(names(yield* Unit.list())).toBe('London')
            expect((yield* Project.with({ unit: Unit }).list()).map(({ unit }) => unit?.name)).toEqual([undefined, undefined, 'London'])
            // This one tells about the units too, so it finds only where she may list them.
            expect(yield* Project.where({ unitId: { within: london.id } }).count()).toBe(1)
            expect(yield* Project.where({ unitId: { within: berlin.id } }).count()).toBe(0)
            greta.branches = greta.branches.slice(0, 1)
            expect(yield* tagOf(Project.where({ unitId: { within: berlin.id } }).count())).toBe('AccessDenied')
          }),
        ),
      slow,
    )

    it.live(
      'never narrows a read whose own grant is for the whole workspace',
      () =>
        run(
          Effect.gen(function* () {
            const { berlin } = yield* organisation
            const where = { unitId: { within: berlin.id } }
            greta.grants = new Set(['ListProject'])
            for (const grants of [['ListUnit'], ['ListUnit', 'ListProject']]) {
              greta.branches = [{ within: berlin.id, grants: new Set(grants) }]
              expect(yield* Project.aggregate({ all: count() })).toEqual({ all: 3 })
              const refused = yield* Effect.flip(Project.aggregate({ all: count(), berlin: count({ where }) }))
              expect(refused).toMatchObject({ _tag: 'AccessDenied', operation: 'ListUnit' })
              expect(yield* tagOf(Project.where(where).list())).toBe('AccessDenied')
              // `with` reads each model under its own grant, so it narrows only the units.
              const units = (yield* Project.with({ unit: Unit }).list()).map(({ unit }) => unit?.name)
              expect(units).toEqual(['Berlin', 'Shop', undefined])
            }
          }),
        ),
      slow,
    )

    it.live(
      'filters by another tree only for somebody with a branch in it',
      () =>
        run(
          Effect.gen(function* () {
            const { berlin, inBerlin } = yield* organisation
            const shelf = yield* Shelf.create({ name: 'Top' }).pipe(as('ana'))
            yield* Project.update(inBerlin.project, { shelfId: shelf.id }).pipe(as('ana'))
            const onShelf = Project.where({ shelfId: { within: shelf.id } })
            manages(berlin.id)
            greta.grants = new Set(['ListShelf'])
            expect(yield* onShelf.count()).toBe(0)
            manages(berlin.id, shelf.id)
            expect(titles(yield* onShelf.list())).toBe('Berlin project')
          }),
        ),
      slow,
    )

    it.live(
      'ends a stream when the branches change under it',
      () =>
        run(
          Effect.gen(function* () {
            const { berlin, london } = yield* organisation
            const system = `'workspace:team', 1, 0, 0`
            const { execute } = yield* Database
            yield* execute(`with recursive n(i) as (select 1 union all select i + 1 from n where i < 600)
              insert into project (id, scope, revision, createdAt, updatedAt, title, cost, unitId)
              select 'project_' || i, ${system}, 'p', 1, '${berlin.id}' from n`)
            manages(berlin.id, london.id)
            const read = Project.stream().pipe(
              Stream.tap(() => Effect.sync(() => manages(berlin.id))),
              Stream.runDrain,
            )
            expect(yield* tagOf(read)).toBe('InvalidInput')
          }),
        ),
      slow,
    )

    it.live(
      'reads a branch although a record outside it does not fit its model',
      () =>
        run(
          Effect.gen(function* () {
            const { berlin, inLondon } = yield* organisation
            manages(berlin.id)
            const { execute } = yield* Database
            yield* execute(`update project set cost = 1.5 where id = '${inLondon.project.id}'`)
            expect(yield* tagOf(Project.list().pipe(as('ana')))).toBe('InvalidRecord')
            expect(yield* Project.count()).toBe((yield* Project.list()).length)
            expect(yield* tagOf(Project.find(inLondon.project.id))).toBe('NotFound')
          }),
        ),
      slow,
    )

    it.live(
      'takes as many conditions as for somebody who sees everything',
      () =>
        run(
          Effect.gen(function* () {
            const { berlin } = yield* organisation
            manages(berlin.id)
            const narrowed = (times: number, model: any): any =>
              times === 0 ? model : narrowed(times - 1, model.where({ unitId: { within: berlin.id } }))
            const most = narrowed(50, Project)
            const where = { unitId: { within: berlin.id }, helperId: null, cost: { min: 0, max: 99 } }
            for (const person of ['greta', 'ana']) {
              expect(yield* most.count().pipe(as(person))).toBe(2)
              expect(yield* most.paginate().pipe(as(person))).toMatchObject({ hasMore: false })
              // 25 of these hold 75 values, and the 15 around them 15 more.
              const asked = Object.fromEntries(Array.from({ length: 25 }, (_, at) => [`n${at}`, count({ where })]))
              const found: any = yield* narrowed(0, Project).aggregate(asked).pipe(as(person), Effect.result)
              expect(found._tag).toBe('Success')
            }

            // The most one call takes: 40 numbers, 100 conditions and 90 values. Each value starts a walk of its own.
            const starts = (kind: string) => (at: number) => (at === 0 ? undefined : `${kind}_${at}`)
            const [unit, project] = [starts('unit'), starts('project')]
            const widest = (values: number) => {
              const numbers = Array.from({ length: 40 }, (_, at) => {
                const own = { unitId: { within: unit(at) ?? berlin.id }, afterId: { within: project(at) ?? 'project_none' } }
                return [`n${at}`, sum('cost', { where: at === 0 ? { unitId: own.unitId } : own })]
              })
              const helped = (at: number, query: any): any =>
                at === 0 ? query : helped(at - 1, query.where({ helperId: { within: `unit_h${at}` } }))
              const empty = (at: number, query: any): any => (at === 0 ? query : empty(at - 1, query.where({ tagId: null })))
              return empty(10, helped(values - 79, Project)).aggregate(Object.fromEntries(numbers))
            }
            for (const person of ['greta', 'ana']) {
              const most: any = yield* widest(90).pipe(as(person))
              expect(Object.keys(most)).toHaveLength(40)
              expect(yield* tagOf(widest(91).pipe(as(person)) as Effect.Effect<any, any>)).toBe('InvalidInput')
            }
          }),
        ),
      slow,
    )
  })
}

it.live(
  'reads only the branch from local D1, and walks it once however many filters there are',
  () =>
    Effect.gen(function* () {
      const d1 = (yield* localD1) as any
      const sent: Array<readonly [string, ReadonlyArray<unknown>]> = []
      const prepare = (query: string) => {
        const statement = d1.prepare(query)
        const bind = (...values: ReadonlyArray<unknown>) => {
          sent.push([query, values])
          return statement.bind(...values)
        }
        return new Proxy(statement, {
          get: (target, key) => {
            if (key === 'bind') return bind
            return typeof target[key] === 'function' ? target[key].bind(target) : target[key]
          },
        })
      }
      const spied = { prepare, batch: d1.batch.bind(d1), exec: d1.exec.bind(d1) }
      /** What D1 bills for one call. */
      const rowsRead = Effect.fnUntraced(function* (call: Effect.Effect<unknown, any, any>) {
        sent.length = 0
        yield* call
        const again = sent.map(([query, values]) => d1.prepare(query).bind(...values).all())
        const results: ReadonlyArray<any> = yield* Effect.promise(() => Promise.all(again))
        return results.reduce((total, { meta }) => total + meta.rows_read, 0)
      })
      yield* Effect.gen(function* () {
        const { execute } = yield* Database
        const numbers = (to: number) => `with recursive n(i) as (select 1 union all select i + 1 from n where i < ${to})`
        const system = `'workspace:team', 1, 0, 0`
        // Six below each. The branch of `unit_7` holds 43 units with 20 projects each, of 1500 and 30000.
        yield* execute(`${numbers(1500)} insert into unit (id, scope, revision, createdAt, updatedAt, name, parentId)
          select 'unit_' || i, ${system}, 'u' || i, case i when 1 then null else 'unit_' || ((i + 4) / 6) end from n`)
        yield* execute(`${numbers(30000)} insert into project (id, scope, revision, createdAt, updatedAt, title, cost, unitId)
          select 'project_' || i, ${system}, 'p' || i, 1, 'unit_' || (i % 1500 + 1) from n`)
        manages('unit_8')
        const units = (yield* Unit.count()) as number
        const projects = (yield* Project.count()) as number
        expect(units).toBeLessThan(100)
        expect(projects).toBe(units * 20)
        const all = yield* rowsRead(Project.count())
        expect(all).toBeLessThan(2 * projects)
        const most: any = Array.from({ length: 50 }).reduce(
          (query: any) => query.where({ unitId: { within: 'unit_8' } }),
          Project,
        )
        expect(yield* most.count()).toBe(projects)
        const few: any = Project.where({ unitId: { within: 'unit_8' } })
        const [one, fifty] = [yield* rowsRead(few.count()), yield* rowsRead(most.count())]
        // Each filter walks its own branch, and none of them walks the caller's again.
        const each = (fifty - one) / 49
        expect(each).toBeLessThan(12 * units)
        expect(yield* rowsRead(Project.find('project_7'))).toBeLessThan(20)
        expect((yield* Project.find('project_7')).title).toBe('p7')
      }).pipe(as('greta'), Effect.provide(appOn(Layer.orDie(D1.layer(spied as never)))))
    }) as Effect.Effect<void>,
  slow,
)

describe('a model says which link decides', () => {
  const Branch = model('Branch', { name: text.editable(), parent: belongsTo(itself).nullable().editable() })
  const Marked = Branch.access({ within: 'parent' })

  it('or stops the app with the reason', () => {
    const Hidden = model('Hidden', { title: text.editable(), branch: belongsTo(Marked).optional() })
    // @ts-expect-error Callers cannot read this link.
    expect(() => Hidden.access({ within: 'branch' })).toThrow('Hidden has no link of that name that callers can read')
    // @ts-expect-error This is no link.
    expect(() => Branch.access({ within: 'name' })).toThrow('Branch has no link of that name')
    const Loose = model('Loose', { title: text.editable(), branch: belongsTo(Branch).editable() })
    expect(() => Loose.access({ within: 'branch' })).toThrow('Add .access({ within }) to Branch')
    // One record between is one too many.
    const Task = model('Task', { title: text.editable(), branch: belongsTo(Marked).editable() }).access({ within: 'branch' })
    const Comment = model('Comment', { body: text.editable(), task: belongsTo(Task).editable() })
    expect(() => Comment.access({ within: 'task' })).toThrow('Task is not a tree that says who sees it')
    const Coded = model('Coded', { code: text.unique().editable(), branch: belongsTo(Marked).editable() })
    expect(() => Coded.access({ within: 'branch' })).toThrow('Coded.code is unique in the whole workspace')
    expect(() => models('Org', [Marked, Loose])).toThrow('Loose.branchId points to Branch as it was before .access()')
  })

  it('and keeps `access` for itself', () => {
    // @ts-expect-error The name is taken.
    expect(() => Branch.actions({ access: { set: ['name'] } })).toThrow('access')
  })

  it('in any order with the rest', () => {
    const makes = [
      () => Branch.recoverable().access({ within: 'parent' }).actions({ clear: { set: { name: '' } } }),
      () => Branch.actions({ clear: { set: { name: '' } } }).access({ within: 'parent' }).recoverable(),
    ]
    for (const make of makes) {
      const { within, recoverable, operations } = inspect(make())
      expect([within, recoverable, 'clear' in operations]).toEqual(['parent', true, true])
    }
  })

  it('and inspect says it in words', () => {
    expect(inspect(Project).within).toBe('unit')
    expect(String(inspect(Project))).toContain('A role in one branch reads and changes it through `unit`.')
    expect(inspect(Tag)).not.toHaveProperty('within')
    expect(String(inspect(Tag))).not.toContain('branch')
  })
})
