import { AccessEvidence } from '@ta-sdk/core'
import { belongsTo, createTables, type Database, type Id, integer, itself, model, models, text } from '@ta-sdk/db'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import { as } from './databases.fixture.test.ts'

const parent = belongsTo(itself).nullable().default(null).editable()

export const Unit = model('Unit', { name: text.editable(), parent })
  .access({ within: 'parent' })
  .actions({ rename: { set: ['name'] } })
/** Not marked, so it belongs to the whole workspace. */
export const Tag = model('Tag', { name: text.editable(), parent })
/** A second marked tree. Only some tests give a role a branch of it. Its actions change the place of a shelf. */
export const Shelf = model('Shelf', { name: text.editable(), parent })
  .access({ within: 'parent' })
  .recoverable()
  .actions({
    lift: { set: { parentId: null } },
    label: { input: ['name'], set: ({ parentId }, { name }) => ({ name, parentId }) },
    put: { input: ['parentId'], set: (_, { parentId }) => ({ parentId }) },
  })
export const Project = model('Project', {
  title: text.editable(),
  cost: integer.default(0).editable(),
  unit: belongsTo(Unit).editable(),
  helper: belongsTo(Unit).nullable().default(null).editable(),
  after: belongsTo(itself).nullable().default(null).editable(),
  tag: belongsTo(Tag).nullable().default(null).editable(),
  shelf: belongsTo(Shelf).nullable().default(null).editable(),
})
  .recoverable()
  .actions({ finish: { set: { cost: 0 } } })
  .access({ within: 'unit' })
/** `payer` is required, and still can be a unit that the reader does not see. */
export const Paper = model('Paper', {
  title: text.editable(),
  unit: belongsTo(Unit).editable(),
  payer: belongsTo(Unit).editable(),
}).access({ within: 'unit' })

export const list = [Unit, Tag, Shelf, Project, Paper]
export const everything = list.flatMap(({ definition }) => definition.operations)

interface Role {
  readonly within: string
  readonly grants: ReadonlySet<string>
}
/** The branches of greta. She has no role for the whole workspace, except for `grants`. */
export const greta: { branches: ReadonlyArray<Role>; grants: ReadonlySet<string> } = {
  branches: [],
  grants: new Set(),
}
export const manages = (...within: ReadonlyArray<string>) => {
  greta.grants = new Set()
  greta.branches = within.map((id) => ({ within: id, grants: new Set(everything) }))
}

/** `greta` has what is above, `ben` everything of another workspace, and anybody else everything of this one. */
const evidence = Layer.succeed(AccessEvidence, {
  resolve: (headers) =>
    Effect.sync(() => {
      const id = headers['x-actor'] ?? ''
      const actor = { id, scope: id === 'ben' ? 'other' : 'team' }
      return id === 'greta' ? { actor, ...greta } : { actor, grants: new Set(everything) }
    }),
})

/** The app on an empty database. */
export const appOn = (database: Layer.Layer<Database>) =>
  models('Org', list).pipe(
    Layer.provide(evidence),
    Layer.provideMerge(Layer.effectDiscard(Effect.orDie(createTables(list)))),
    Layer.provideMerge(database),
  )

/** Group > Europe > Berlin > Shop, and Europe > London. Berlin, Shop and London each have some records. */
export const organisation = Effect.gen(function* () {
  const unit = (name: string, parentId: Id<typeof Unit> | null) => Unit.create({ name, parentId })
  const group = yield* unit('Group', null)
  const europe = yield* unit('Europe', group.id)
  const berlin = yield* unit('Berlin', europe.id)
  const shop = yield* unit('Shop', berlin.id)
  const london = yield* unit('London', europe.id)
  const fill = Effect.fnUntraced(function* (unitId: Id<typeof Unit>, name: string, cost: number) {
    const gone = yield* Project.create({ title: `${name} gone`, cost, unitId })
    yield* Project.delete(gone)
    return {
      unit: yield* Unit.find(unitId),
      project: yield* Project.create({ title: `${name} project`, cost, unitId }),
      gone: { id: gone.id, revision: gone.revision + 1 },
      paper: yield* Paper.create({ title: `${name} paper`, unitId, payerId: europe.id }),
    }
  })
  const inBerlin = yield* fill(berlin.id, 'Berlin', 1)
  const inShop = yield* fill(shop.id, 'Shop', 10)
  const inLondon = yield* fill(london.id, 'London', 100)
  return { group, europe, berlin, shop, london, inBerlin, inShop, inLondon }
}).pipe(as('ana'))
