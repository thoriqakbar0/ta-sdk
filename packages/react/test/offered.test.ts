import { belongsTo, expose, itself, model, oneOf, text } from '@ta-sdk/db'
import { api } from '@ta-sdk/interop/http'
import { client } from '@ta-sdk/interop/client'
import { createElement } from 'react'
import { afterEach, expect, it } from 'vitest'
import { type Model, OperationsProvider, readModels, type SignedIn, useModels, useOffered, useRefresh } from '../src/index.ts'
import { settle } from './crm.ts'
import { draw } from './draw.ts'

const Unit = model('Unit', {
  name: text.editable(),
  parent: belongsTo(itself).nullable().default(null).editable(),
})
  .access({ within: 'parent' })
  .actions({
    rename: { set: ['name'] },
    move: { set: ['parentId'] },
    place: { set: ['name', 'parentId'] },
    free: { set: { parentId: null } },
  })
const Project = model('Project', {
  title: text.editable(),
  unit: belongsTo(Unit).editable(),
  status: oneOf('planned', 'done').default('planned').readonly(),
})
  .access({ within: 'unit' })
  .actions({ finish: { set: { status: 'done' } } })
const Product = model('Product', { name: text.editable() }).actions({ sell: { set: { name: 'sold' } } })

const usual = ['list', 'create', 'update', 'delete'] as const
const Api = api('Org', [
  expose(Unit, [...usual, 'rename', 'move', 'place', 'free']),
  expose(Project, [...usual, 'finish']),
  expose(Product, [...usual, 'sell']),
])
const all = Api.outline.map(({ name }) => name)
const lists = all.filter((name) => name.startsWith('List'))

/** Aster holds Berlin and London. Berlin holds the shop, and the shop holds the window. */
const parents = { aster: null, berlin: 'aster', london: 'aster', shop: 'berlin', window: 'shop' } as const
type Place = keyof typeof parents
const below = (id: string, tree: Readonly<Record<string, string | null>>): ReadonlyArray<string> =>
  Object.keys(tree).filter((one) => tree[one] === id).flatMap((one) => [one, ...below(one, tree)])

const drawn: Array<{ leave: () => void }> = []
afterEach(() => drawn.splice(0).forEach(({ leave }) => leave()))

/** One page, as somebody with these roles has it. The answers come from the tree above. */
const open = (start: SignedIn, pageSize = 250) => {
  let me = start
  let tree: Readonly<Record<string, string | null>> = parents
  const reads: Array<string> = []
  let hold: Promise<void> | undefined
  let isLost = false
  const fetch = async (request: Request) => {
    const { where, after = '0' } = (await request.json()) as any
    const branch = where.parentId.within as string
    reads.push(`${new URL(request.url).pathname.slice(1)} ${branch}`)
    await hold
    if (isLost) throw new TypeError('offline')
    const ids = below(branch, tree)
    const next = Number(after) + pageSize
    const items = ids.slice(Number(after), next).map((id) => ({ id }))
    const hasMore = next < ids.length
    return Response.json({ items, hasMore, nextCursor: hasMore ? String(next) : null })
  }
  const org = client<typeof Api>('http://org.example', { fetch })
  const models = readModels(JSON.parse(JSON.stringify(Api.outline)), org)
  const named = (name: string, from: ReadonlyArray<Model> = models) => from.find((one) => one.name === name)!
  let refresh = async () => {}
  /** Asks the hook about records, and gives what the newest drawing got. */
  const offers = async (about: Readonly<Record<string, readonly [model: string, record: object]>>) => {
    const got: Record<string, Model> = {}
    const One = ({ name }: { name: string }) => {
      const [model, record] = about[name]!
      got[name] = useOffered(named(model), record)
      return null
    }
    const Page = () => {
      refresh = useRefresh()
      return Object.keys(about).map((name) => createElement(One, { key: name, name }))
    }
    drawn.push(draw(() => createElement(OperationsProvider, { whoAmI: async () => me }, createElement(Page))))
    for (let turn = 0; turn < 8; turn += 1) await settle()
    return (name: string) => keysOf(got[name]!)
  }
  return {
    models,
    named,
    reads,
    offers,
    refresh: async () => {
      await refresh()
      for (let turn = 0; turn < 8; turn += 1) await settle()
    },
    becomes: (next: SignedIn) => (me = next),
    moves: (id: Place, to: Place) => (tree = { ...tree, [id]: to }),
    waits: (until: Promise<void> | undefined) => (hold = until),
    loses: (lost: boolean) => (isLost = lost),
  }
}

const keysOf = ({ create, forms, actions, remove }: Model) =>
  [create, ...forms, ...actions, remove].flatMap((change) => (change ? [change.key] : [])).join(' ')

const unit = (id: Place) => ['Unit', { id, parentId: parents[id] }] as const
const project = (unitId: Place) => ['Project', { id: `in ${unitId}`, unitId }] as const
const manages = (...places: ReadonlyArray<Place>) => places.map((within) => ({ within, grants: all }))

const allOfUnit = 'create update rename move place free delete'
const ownOfUnit = 'update rename'
const allOfProject = 'create update finish delete'

it('offers everything on every record to a role for the whole company, and reads nothing for it', async () => {
  const { offers, reads } = open({ grants: all, branches: manages('berlin') })
  const on = await offers({ aster: unit('aster'), london: project('london'), product: ['Product', { id: 'p' }] })
  expect([on('aster'), on('london')]).toEqual([allOfUnit, allOfProject])
  expect(on('product')).toBe('create update sell delete')
  expect(reads).toEqual([])
})

it('offers nothing that is held nowhere', async () => {
  const { offers, reads } = open({ grants: lists, branches: [{ within: 'berlin', grants: ['ListUnit', 'FinishProject'] }] })
  const on = await offers({ berlin: unit('berlin'), shop: project('shop') })
  expect([on('berlin'), on('shop')]).toEqual(['', 'finish'])
  expect(reads).toEqual(['ListUnit berlin'])
})

it('offers a pure manager what the role holds without reading, and never the place of the branch itself', async () => {
  const { offers, reads } = open({ grants: [], branches: manages('berlin') })
  const on = await offers({ berlin: unit('berlin'), shop: unit('shop'), project: project('berlin') })
  expect([on('berlin'), on('shop'), on('project')]).toEqual([ownOfUnit, allOfUnit.replace(' free', ''), allOfProject])
  expect(reads).toEqual([])
})

it('reads what is below the branches of a mixed role, once for the whole page', async () => {
  const { offers, reads } = open({ grants: lists, branches: manages('berlin') })
  const on = await offers({
    aster: unit('aster'),
    berlin: unit('berlin'),
    london: unit('london'),
    window: unit('window'),
    inBerlin: project('berlin'),
    inLondon: project('london'),
    inWindow: project('window'),
  })
  expect(['aster', 'london', 'inLondon'].map(on)).toEqual(['', '', ''])
  expect(on('berlin')).toBe(ownOfUnit)
  expect(on('window')).toBe(allOfUnit.replace(' free', ''))
  expect([on('inBerlin'), on('inWindow')]).toEqual([allOfProject, allOfProject])
  expect(reads).toEqual(['ListUnit berlin'])
})

it('reads every page of a big branch', async () => {
  const { offers, reads } = open({ grants: lists, branches: manages('aster') }, 1)
  const on = await offers({ window: project('window') })
  expect(on('window')).toBe(allOfProject)
  expect(reads).toHaveLength(4)
})

it('keeps the rights of two branches apart, and lets one stand below the other', async () => {
  const seesLondon = { within: 'london', grants: lists }
  const apart = open({ grants: [], branches: [...manages('berlin'), seesLondon] })
  const on = await apart.offers({ london: unit('london'), project: project('london'), berlin: unit('berlin'), shop: unit('shop') })
  expect([on('london'), on('project'), on('berlin')]).toEqual(['', '', ownOfUnit])
  expect(on('shop')).toBe(allOfUnit.replace(' free', ''))

  const nested = open({ grants: [], branches: manages('berlin', 'shop') })
  const over = await nested.offers({ berlin: unit('berlin'), shop: unit('shop'), window: unit('window') })
  // The shop is a branch of its own, and stands below another one that holds the same.
  expect([over('berlin'), over('shop'), over('window')]).toEqual([ownOfUnit, ...Array(2).fill(allOfUnit.replace(' free', ''))])
})

it('tells by a place alone whether something may be added there', async () => {
  const { offers } = open({ grants: lists, branches: manages('berlin') })
  const on = await offers({
    inShop: ['Project', { unitId: 'shop' }],
    inLondon: ['Project', { unitId: 'london' }],
    nowhere: ['Project', {}],
    belowBerlin: ['Unit', { parentId: 'berlin' }],
    atTop: ['Unit', { parentId: null }],
  })
  expect(on('inShop')).toContain('create')
  expect(on('belowBerlin')).toContain('create')
  expect([on('inLondon'), on('nowhere'), on('atTop')]).toEqual(['', '', ''])
})

it('adds nothing in a unit that somebody sees beside the branch where they see projects', async () => {
  const seesUnits = { grants: ['ListUnit'], branches: manages('berlin') }
  const { offers, reads } = open(seesUnits)
  const on = await offers({ inLondon: ['Project', { unitId: 'london' }], inShop: ['Project', { unitId: 'shop' }] })
  expect([on('inLondon'), on('inShop')]).toEqual(['', allOfProject])
  expect(reads).toEqual(['ListUnit berlin'])
})

it('offers nothing while it still reads, when that fails, and for a model that follows no tree', async () => {
  const slow = open({ grants: lists, branches: manages('berlin') })
  let answer = () => {}
  slow.waits(new Promise((resolve) => (answer = resolve)))
  const on = await slow.offers({ shop: project('shop'), product: ['Product', { id: 'p' }] })
  expect([on('shop'), on('product')]).toEqual(['', ''])
  answer()
  await slow.refresh()
  expect([on('shop'), on('product')]).toEqual([allOfProject, ''])

  const lost = open({ grants: lists, branches: manages('berlin') }, 1)
  lost.loses(true)
  const without = await lost.offers({ shop: project('window') })
  expect(without('shop')).toBe('')
  expect(lost.reads).toHaveLength(1)
  lost.loses(false)
  await lost.refresh()
  expect(without('shop')).toBe(allOfProject)
})

it('follows a unit that moves away, and a branch that is taken back', async () => {
  const page = open({ grants: lists, branches: manages('berlin') })
  const on = await page.offers({ window: project('window'), berlin: unit('berlin') })
  expect(on('window')).toBe(allOfProject)
  page.moves('shop', 'london')
  await page.refresh()
  expect([on('window'), on('berlin')]).toEqual(['', ownOfUnit])
  page.becomes({ grants: lists, branches: [] })
  await page.refresh()
  expect(on('berlin')).toBe('')
})

it('wants a place from somebody who may not leave it empty', async () => {
  const placeIn = async (me: SignedIn) => {
    const { models, named, offers } = open(me)
    await offers({})
    let mine: ReadonlyArray<Model> = []
    const Look = () => {
      mine = useModels(models)
      return null
    }
    drawn.push(draw(() => createElement(OperationsProvider, { whoAmI: async () => me }, createElement(Look))))
    await settle()
    await settle()
    const parentOf = (inputs: Model['fields'] | undefined) => inputs?.find(({ name }) => name === 'parentId')
    const { create, forms } = named('Unit', mine)
    return [parentOf(create?.inputs), parentOf(forms.find(({ key }) => key === 'update')?.inputs)]
  }
  const optional = [{ nullable: true, required: false }, { nullable: true, required: false }]
  expect(await placeIn({ grants: all })).toMatchObject(optional)
  const needed = [{ nullable: false, required: true }, { nullable: false, required: false }]
  expect(await placeIn({ grants: [], branches: manages('berlin') })).toMatchObject(needed)
})

it('gives nothing in one branch for a role in another', async () => {
  const finishes = { within: 'berlin', grants: ['FinishProject'] }
  const deletes = { within: 'london', grants: ['DeleteProject'] }
  const page = open({ grants: lists, branches: [finishes, deletes] })
  page.moves('window', 'london')
  const on = await page.offers({ shop: project('shop'), window: project('window'), london: project('london') })
  expect([on('shop'), on('window'), on('london')]).toEqual(['finish', 'delete', 'delete'])

  // Berlin below Aster, with less there than above it and beside it.
  const nested = open({ grants: lists, branches: [{ within: 'aster', grants: ['FinishProject'] }, ...manages('berlin')] })
  const over = await nested.offers({ london: project('london'), window: project('window') })
  expect([over('london'), over('window')]).toEqual(['finish', allOfProject])
})

it('adds nothing at a place that somebody knows only from a project', async () => {
  const seesProjects = (units: ReadonlyArray<string>) => ({
    grants: ['ListProject'],
    branches: [{ within: 'berlin', grants: ['CreateProject', ...units] }],
  })
  const places = { inLondon: ['Project', { unitId: 'london' }], inBerlin: ['Project', { unitId: 'berlin' }], inShop: ['Project', { unitId: 'shop' }] } as const
  const some = await open(seesProjects(['ListUnit'])).offers(places)
  expect([some('inLondon'), some('inBerlin'), some('inShop')]).toEqual(['', 'create', 'create'])
  // Without the right to list units it knows only the top.
  const none = await open(seesProjects([])).offers(places)
  expect([none('inLondon'), none('inBerlin'), none('inShop')]).toEqual(['', 'create', ''])
})
