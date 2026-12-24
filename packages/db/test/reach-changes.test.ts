import { publicError } from '@ta-sdk/core'
import { Database, expose, type Id, inspect } from '@ta-sdk/db'
import { D1 } from '@ta-sdk/db/d1'
import { describe, expect, expectTypeOf, it } from '@effect/vitest'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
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
type UnitId = Id<typeof Unit>
type ProjectId = Id<typeof Project>
const noUnit = 'unit_none' as UnitId
const noProject = 'project_none' as ProjectId
const noShelf = 'shelf_none' as Id<typeof Shelf>
const missing = (model: string, field: string) => ({ _tag: 'MissingReference', model, field })

for (const [name, database] of databases) {
  const run = <A, E>(body: Effect.Effect<A, E, any>, on = appOn(database)) =>
    body.pipe(as('greta'), Effect.provide(on)) as Effect.Effect<A, E>

  describe(name, () => {
    it.live(
      'refuses every link that leads out of the branch as one to nothing',
      () =>
        run(
          Effect.gen(function* () {
            const { europe, berlin, shop, london, inBerlin, inShop, inLondon } = yield* organisation
            const [shelf, tag] = yield* Effect.all([Shelf.create({ name: 'Top' }), Tag.create({ name: 'Red' })]).pipe(as('ana'))
            manages(berlin.id)
            const { project, paper } = inBerlin
            const place = { title: 'x', unitId: berlin.id }
            for (const unitId of [europe.id, london.id, noUnit]) {
              const refused = [
                [Project.create({ ...place, unitId }), 'Project', 'unitId'],
                [Project.create({ ...place, helperId: unitId }), 'Project', 'helperId'],
                [Project.update(project, { unitId }), 'Project', 'unitId'],
                [Project.update(project, { title: 'y', helperId: unitId }), 'Project', 'helperId'],
                [Paper.create({ ...place, payerId: unitId }), 'Paper', 'payerId'],
                [Paper.update(paper, { unitId }), 'Paper', 'unitId'],
                [Unit.create({ name: 'x', parentId: unitId }), 'Unit', 'parentId'],
                [Unit.update(shop, { parentId: unitId }), 'Unit', 'parentId'],
              ] as const
              for (const [change, model, field] of refused) {
                expect(yield* Effect.flip(change as Effect.Effect<unknown, any, any>)).toEqual(expect.objectContaining(missing(model, field)))
              }
            }
            for (const afterId of [inLondon.project.id, inLondon.gone.id, noProject]) {
              expect(yield* Effect.flip(Project.create({ ...place, afterId }))).toMatchObject(missing('Project', 'afterId'))
              expect(yield* Effect.flip(Project.update(project, { afterId }))).toMatchObject(missing('Project', 'afterId'))
            }
            // She has no branch in the tree of shelves.
            for (const shelfId of [shelf.id, noShelf]) {
              expect(yield* Effect.flip(Project.update(project, { shelfId }))).toMatchObject(missing('Project', 'shelfId'))
            }
            // Without a unit above, it would be in no branch at all.
            expect(yield* Effect.flip(Unit.create({ name: 'x' }))).toMatchObject(missing('Unit', 'parentId'))
            expect(yield* Effect.flip(Unit.update(shop, { parentId: null }))).toMatchObject(missing('Unit', 'parentId'))

            expect(yield* Project.find(project.id)).toEqual(project)
            expect(yield* Unit.count().pipe(as('ana'))).toBe(5)
            expect(yield* Project.count().pipe(as('ana'))).toBe(3)

            // Inside, links work in every direction, and so does one to what belongs to the whole workspace.
            const moved = yield* Project.update(project, { unitId: shop.id, helperId: berlin.id, afterId: inShop.project.id, tagId: tag.id })
            expect(moved).toMatchObject({ unitId: shop.id, helperId: berlin.id, afterId: inShop.project.id, tagId: tag.id })
          }),
        ),
      slow,
    )

    it.live(
      'keeps a hidden link that a record already has',
      () =>
        run(
          Effect.gen(function* () {
            const { europe, berlin, london, inBerlin, inLondon } = yield* organisation
            const given = { helperId: london.id, afterId: inLondon.project.id }
            const project = yield* Project.update(inBerlin.project, given).pipe(as('ana'))
            manages(berlin.id)
            const saved = yield* Project.update(project, { ...given, title: 'Saved', unitId: berlin.id })
            expect(saved).toMatchObject({ ...given, title: 'Saved' })
            expect(yield* Paper.update(inBerlin.paper, { title: 'Saved', payerId: europe.id })).toMatchObject({ title: 'Saved' })
            // A loop through a hidden record is refused as any other, and only this tells of it.
            const mine = yield* Project.create({ title: 'Mine', unitId: berlin.id })
            const hidden = yield* Project.find(inLondon.project.id).pipe(as('ana'))
            yield* Project.update(hidden, { afterId: mine.id }).pipe(as('ana'))
            expect(yield* tagOf(Project.update(mine, { afterId: saved.id }))).toBe('UnderItself')
            // Taken away once, it cannot be put back.
            const without = yield* Project.update(saved, { helperId: null })
            expect(yield* Effect.flip(Project.update(without, { helperId: london.id }))).toMatchObject(missing('Project', 'helperId'))
          }),
        ),
      slow,
    )

    it.live(
      'leaves the place of the branch itself to whoever has the unit above it',
      () =>
        run(
          Effect.gen(function* () {
            const { europe, berlin, shop, london, inBerlin } = yield* organisation
            manages(berlin.id)
            const renamed = yield* Unit.update(berlin, { name: 'Berlin 2', parentId: europe.id })
            expect(renamed.name).toBe('Berlin 2')
            const again = yield* renamed.rename({ name: 'Berlin 3' })
            for (const parentId of [null, london.id, shop.id, noUnit]) {
              expect(yield* Effect.flip(Unit.update(again, { parentId }))).toEqual(
                expect.objectContaining({ _tag: 'AccessDenied', operation: 'UpdateUnit' }),
              )
            }
            expect(yield* Effect.flip(Unit.delete(again))).toMatchObject({ _tag: 'AccessDenied', operation: 'DeleteUnit' })
            expect(yield* tagOf(Unit.delete(berlin))).toBe('Conflict')
            // What is below it moves and goes.
            const team = yield* Unit.create({ name: 'Team', parentId: shop.id })
            expect(yield* tagOf(Unit.update(shop, { parentId: team.id }))).toBe('UnderItself')
            yield* Unit.delete(yield* Unit.update(team, { parentId: berlin.id }))
            yield* Project.delete(inBerlin.project)

            // With a branch above as well, the place is theirs.
            manages(berlin.id, shop.id)
            expect((yield* Unit.update(shop, { parentId: berlin.id, name: 'Shop 2' })).name).toBe('Shop 2')
            const other = yield* Unit.create({ name: 'Other', parentId: berlin.id })
            const under = yield* Unit.update(shop.id, { parentId: other.id }, { revision: 2 })
            manages(shop.id)
            expect(yield* tagOf(Unit.update(under, { parentId: shop.id }))).toBe('AccessDenied')
          }),
        ),
      slow,
    )

    it.live(
      'holds for actions, and for a tree whose records can come back',
      () =>
        run(
          Effect.gen(function* () {
            const shelf = (name: string, parentId: Id<typeof Shelf> | null) => Shelf.create({ name, parentId }).pipe(as('ana'))
            const top = yield* shelf('Top', null)
            const mine = yield* shelf('Mine', top.id)
            const theirs = yield* shelf('Theirs', top.id)
            const low = yield* shelf('Low', mine.id)
            manages(mine.id)
            // `label` gives the parent it has, so it moves nothing.
            const labelled = yield* mine.label({ name: 'Mine 2' })
            expect([labelled.name, labelled.parentId]).toEqual(['Mine 2', top.id])
            for (const move of [labelled.lift(), labelled.put({ parentId: theirs.id }), labelled.put({ parentId: null })]) {
              expect(yield* tagOf(move)).toBe('AccessDenied')
            }
            expect(yield* Effect.flip(low.lift())).toMatchObject(missing('Shelf', 'parentId'))
            for (const parentId of [theirs.id, noShelf]) {
              expect(yield* Effect.flip(low.put({ parentId }))).toMatchObject(missing('Shelf', 'parentId'))
            }

            yield* Shelf.delete(low)
            const [gone] = yield* Shelf.deleted.list()
            yield* Shelf.forceDelete(yield* Shelf.restore(gone!))
            for (const remove of [Shelf.delete(labelled), Shelf.forceDelete(labelled)]) {
              expect(yield* tagOf(remove)).toBe('AccessDenied')
            }
            yield* Shelf.delete(labelled).pipe(as('ana'))
            const [deleted] = yield* Shelf.deleted.list()
            expect(deleted?.id).toBe(mine.id)
            for (const change of [Shelf.restore(deleted!), Shelf.forceDelete(deleted!)]) {
              expect(yield* tagOf(change as Effect.Effect<unknown, any, any>)).toBe('AccessDenied')
            }
          }),
        ),
      slow,
    )

    it.live(
      'never names a model whose records she cannot see when something still points to a record',
      () =>
        run(
          Effect.gen(function* () {
            const { berlin, shop, inLondon, inShop } = yield* organisation
            const team = yield* Unit.create({ name: 'Team', parentId: berlin.id }).pipe(as('ana'))
            yield* Project.update(inLondon.project, { helperId: team.id }).pipe(as('ana'))
            yield* Paper.update(inLondon.paper, { payerId: team.id }).pipe(as('ana'))
            const paper = yield* Paper.create({ title: 'p', unitId: berlin.id, payerId: team.id }).pipe(as('ana'))
            manages(berlin.id)
            const refused = Effect.flip(Unit.delete(team))
            expect(yield* refused).toMatchObject({ _tag: 'StillReferenced', model: 'Unit', by: ['Paper'] })
            expect(yield* refused.pipe(as('ana'))).toMatchObject({ by: ['Project', 'Paper'] })
            yield* Paper.delete(paper)
            const hidden = yield* refused
            expect(hidden).toMatchObject({ _tag: 'StillReferenced', model: 'Unit', by: [] })
            expect(publicError(hidden)).toEqual({
              code: 'StillReferenced',
              message: 'Something you may not see still points here, so it was not deleted.',
              next: 'Do not retry. Ask somebody who sees more to delete it or point it elsewhere.',
            })
            // A deleted record that she may see counts too.
            yield* Project.delete(inShop.project)
            expect(yield* Effect.flip(Unit.delete(shop))).toMatchObject({ by: ['Project', 'Paper'] })
          }),
        ),
      slow,
    )

    it.live(
      'adds up what each role allows, each in its own branch',
      () =>
        run(
          Effect.gen(function* () {
            const { berlin, shop, london, inBerlin, inLondon } = yield* organisation
            const reads = ['ListProject', 'FindProject', 'ListUnit', 'FindUnit']
            greta.grants = new Set(reads)
            greta.branches = [{ within: berlin.id, grants: new Set(['UpdateProject', 'CreateProject', 'FinishProject']) }]
            // She sees all of it, and changes only Berlin.
            expect(yield* Project.count()).toBe(3)
            expect(yield* tagOf(inLondon.project.finish())).toBe('NotFound')
            expect((yield* inBerlin.project.finish()).cost).toBe(0)
            const seen = yield* Project.find(inBerlin.project.id)
            expect(yield* Effect.flip(Project.update(seen, { unitId: london.id }))).toMatchObject(missing('Project', 'unitId'))
            expect(yield* tagOf(Project.delete(seen))).toBe('AccessDenied')

            // One operation works in the branches that grant it, and moves between those.
            const update = new Set(['UpdateProject'])
            greta.branches = [
              { within: berlin.id, grants: update },
              { within: london.id, grants: new Set([...update, 'DeleteProject']) },
            ]
            expect(yield* tagOf(Project.delete(seen))).toBe('NotFound')
            const moved = yield* Project.update(seen, { unitId: london.id })
            yield* Project.delete(moved)

            // A grant for the whole workspace is never narrowed. The README warns that this gives a hidden record away.
            manages(shop.id)
            greta.grants = new Set(['UpdateProject'])
            const { id, revision } = inLondon.project
            expect((yield* Project.update(id, { title: 'All' }, { revision })).title).toBe('All')
          }),
        ),
      slow,
    )

    it.live(
      'closes a model that says nothing about branches to every change',
      () =>
        run(
          Effect.gen(function* () {
            const { berlin } = yield* organisation
            const tag = yield* Tag.create({ name: 'Red' }).pipe(as('ana'))
            manages(berlin.id)
            for (const change of [Tag.create({ name: 'x' }), Tag.update(tag, { name: 'x' }), Tag.delete(tag)]) {
              expect(yield* tagOf(change as Effect.Effect<unknown, any, any>)).toBe('AccessDenied')
            }
          }),
        ),
      slow,
    )

    /** The app, and a way to let somebody else finish a change just before the next write. */
    const overlapping = () => {
      let first: Effect.Effect<unknown, any, any> | undefined
      const held = Layer.effect(
        Database,
        Effect.map(Database, (real) => ({
          ...real,
          write: (queries) =>
            Effect.suspend(() => {
              const change = first
              first = undefined
              return Effect.andThen(change ? Effect.orDie(change) : Effect.void, real.write(queries)) as Effect.Effect<void, any>
            }),
        })),
      ).pipe(Layer.provide(database))
      const during = <A, E, R>(change: Effect.Effect<unknown, any, any>, slow: Effect.Effect<A, E, R>) =>
        Effect.gen(function* () {
          const services = yield* Effect.context<any>()
          first = change.pipe(as('ana'), Effect.provideContext(services))
          return yield* slow
        })
      return { app: appOn(held), during }
    }

    const { app, during } = overlapping()
    it.live(
      'lets nothing out or in when the tree changes between the check and the write',
      () =>
        run(
          Effect.gen(function* () {
            const { berlin, shop, london, inBerlin, inShop } = yield* organisation
            manages(berlin.id)
            const leave = Effect.flatMap(Unit.find(shop.id), (unit) => Unit.update(unit, { parentId: london.id }))
            const comeBack = Effect.flatMap(Unit.find(shop.id), (unit) => Unit.update(unit, { parentId: berlin.id })).pipe(as('ana'))
            const create = Project.create({ title: 'x', unitId: shop.id })
            expect(yield* Effect.flip(during(leave, create))).toMatchObject(missing('Project', 'unitId'))
            yield* comeBack
            const move = Project.update(inBerlin.project, { unitId: shop.id })
            expect(yield* Effect.flip(during(leave, move))).toMatchObject(missing('Project', 'unitId'))
            yield* comeBack
            // Counted as made just before its unit left.
            expect((yield* during(leave, inShop.project.finish())).cost).toBe(0)
            expect(yield* tagOf(Project.find(inShop.project.id))).toBe('NotFound')
            yield* comeBack
            // The record itself left.
            const away = Project.update(inBerlin.project, { unitId: london.id })
            expect(yield* tagOf(during(away, inBerlin.project.finish()))).toBe('NotFound')
            // Something hidden came to point to it.
            const team = yield* Unit.create({ name: 'Team', parentId: berlin.id })
            const point = Effect.flatMap(Project.find(inBerlin.project.id), (project) => Project.update(project, { helperId: team.id }))
            expect(yield* Effect.flip(during(point, Unit.delete(team)))).toMatchObject({ _tag: 'StillReferenced', by: [] })
          }),
          app as never,
        ),
      slow,
    )

    it.live(
      'refuses a change that was allowed neither before nor after the tree changed',
      () =>
        run(
          Effect.gen(function* () {
            const { berlin, shop, london, inShop } = yield* organisation
            const put = (id: UnitId, parentId: UnitId) => Effect.flatMap(Unit.find(id), (unit) => Unit.update(unit, { parentId }))
            const unit = (name: string, parentId: UnitId) => Unit.create({ name, parentId }).pipe(as('ana'))
            const depot = yield* unit('Depot', london.id)
            const team = yield* unit('Team', shop.id)
            const paper = Paper.create({ title: 'p', unitId: team.id, payerId: team.id }).pipe(as('ana'))
            // Before, Depot is not in Berlin. After, nothing in Shop is.
            const swap = Effect.andThen(put(shop.id, london.id), put(depot.id, berlin.id))
            const swapBack = Effect.andThen(put(shop.id, berlin.id), put(depot.id, london.id)).pipe(as('ana'))
            const { project } = inShop
            const toDepot = Unit.update(team, { parentId: depot.id })
            const changes = [
              [[berlin.id], Project.update(project, { unitId: depot.id }), 'NotFound'],
              [[berlin.id], Project.update(project, { helperId: depot.id }), 'NotFound'],
              [[berlin.id], toDepot, 'NotFound'],
              // Team is hers all the time, and its place only before.
              [[berlin.id, team.id], toDepot, 'AccessDenied'],
            ] as const
            for (const [branches, change, code] of changes) {
              manages(...branches)
              expect(yield* tagOf(during(swap, change as Effect.Effect<unknown, any, any>))).toBe(code)
              yield* swapBack
            }
            // Before, a paper points to Team. After, Team is not in Berlin, and nobody tells her that it still does.
            const leave = put(shop.id, london.id)
            for (const [branches, still, code] of [
              [[berlin.id], 'NotFound', 'NotFound'],
              [[berlin.id, team.id], 'StillReferenced', 'AccessDenied'],
            ] as const) {
              manages(...branches)
              const sheet = yield* paper
              expect(yield* tagOf(during(leave, Unit.delete(team)))).toBe(still)
              yield* put(shop.id, berlin.id).pipe(as('ana'))
              expect(yield* tagOf(during(Effect.andThen(leave, Paper.delete(sheet)), Unit.delete(team)))).toBe(code)
              yield* put(shop.id, berlin.id).pipe(as('ana'))
            }
            const seen = yield* Effect.all([Project.find(project.id), Unit.find(team.id)]).pipe(as('ana'))
            expect(seen).toEqual([project, team])
          }),
          app as never,
        ),
      slow,
    )
  })
}

it.live(
  'reads the way up in the trip that loads the record on local D1, two rows for each level',
  () =>
    Effect.gen(function* () {
      const d1 = (yield* localD1) as any
      const sent: Array<any> = []
      const prepare = (query: string) => {
        const statement = d1.prepare(query)
        return new Proxy(statement, {
          get: (target, key) => {
            if (key === 'bind') {
              return (...values: ReadonlyArray<unknown>) => {
                const bound = statement.bind(...values)
                if (query.startsWith('select')) sent.push(bound)
                return bound
              }
            }
            return typeof target[key] === 'function' ? target[key].bind(target) : target[key]
          },
        })
      }
      let batches = 0
      const batch = (statements: ReadonlyArray<unknown>) => {
        batches++
        return d1.batch(statements)
      }
      /** The trips of one call, and the rows its reads take. */
      const cost = Effect.fnUntraced(function* (call: Effect.Effect<unknown, any, any>) {
        sent.length = 0
        batches = 0
        yield* call
        const trips = [sent.length, batches]
        const results: ReadonlyArray<any> = yield* Effect.promise(() => Promise.all(sent.map((one) => one.all())))
        return { trips, rows: results.reduce((total, { meta }) => total + meta.rows_read, 0) }
      })
      yield* Effect.gen(function* () {
        const { berlin, inShop } = yield* organisation
        let above = inShop.unit.id
        for (let level = 0; level < 10; level++) {
          above = (yield* Unit.create({ name: `level ${level}`, parentId: above }).pipe(as('ana'))).id
        }
        const make = (unitId: UnitId) => Project.create({ title: 'x', unitId }).pipe(as('ana'))
        const [high, deep, highest] = [yield* make(berlin.id), yield* make(above), yield* make(berlin.id)]
        manages(berlin.id)
        const [near, far, whole] = [yield* cost(high.finish()), yield* cost(deep.finish()), yield* cost(highest.finish().pipe(as('ana')))]
        for (const { trips } of [near, far, whole]) expect(trips).toEqual([1, 1])
        // Eleven levels further down, and each is found by its ID.
        expect(far.rows - near.rows).toBeLessThanOrEqual(2 * 11)
        expect(near.rows - whole.rows).toBeLessThanOrEqual(12)

        // Each branch is read once, and not once for each level.
        const alone = yield* cost(Project.find(deep.id))
        manages(...Array.from({ length: 100 }, (_, n) => `unit_other${n}`), berlin.id)
        const among = yield* cost(Project.find(deep.id))
        expect(among.rows - alone.rows).toBeLessThanOrEqual(100)
      }).pipe(as('greta'), Effect.provide(appOn(Layer.orDie(D1.layer({ prepare, batch, exec: d1.exec.bind(d1) } as never)))))
    }) as Effect.Effect<void>,
  slow,
)

it('says in `inspect` how a change is refused in a branch', () => {
  const codes = (model: any, key: string) => inspect(model).operations[key]!.failures.map(({ code }) => code)
  for (const [model, key] of [[Unit, 'create'], [Project, 'create'], [Shelf, 'lift']] as const) {
    expect(codes(model, key)).toContain('MissingReference')
  }
  for (const operation of Object.values(inspect(Unit).operations)) {
    expect(operation.failures.filter(({ code }) => code === 'AccessDenied')).toHaveLength(1)
  }
  // Only a command sent again gives this, and no app can do that yet.
  for (const code of ['NotFound', 'ProjectExists']) expect(codes(Project, 'create')).not.toContain(code)
  expect(codes(Project, 'update')).toContain('NotFound')
  expectTypeOf<Effect.Error<ReturnType<typeof Project.create>>['_tag']>().toEqualTypeOf<
    'AccessDenied' | 'InvalidInput' | 'NotUnique' | 'MissingReference'
  >()
  expect(expose(Project, ['create'])[0]!.failures.map(({ code }) => code)).not.toContain('NotFound')
  expect(String(inspect(Unit))).toContain('It cannot move or delete its own branch, only what is below.')
  expect(String(inspect(Project))).not.toContain('its own branch')
})
