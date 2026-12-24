import { client } from '@ta-sdk/interop/client'
import { type Change, type Model, OperationsProvider, readModels, type Saved, useModels, useOffered } from '@ta-sdk/react'
import { createElement } from 'react'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { draw } from '../../../packages/react/test/draw.ts'
import { addDemo, people } from '../demo.ts'
import { Api, App, Auth } from '../organisation.ts'

const server = Api.serve(App)
const address = 'http://localhost:1/api'

const post = (path: string, body: object, cookie = '') =>
  new Request(`${address}/${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: 'http://localhost:1', cookie },
    body: JSON.stringify(body),
  })

/** Logs in as one of the demo people, in a browser of their own. */
const enter = async (name: string) => {
  const { email, password } = people.find((one) => one.name === name)!
  const answer = await Auth.fetch(post('auth/LogIn', { email, password }))
  const cookie = answer.headers.getSetCookie().map((one) => one.split(';')[0]).join('; ')
  const app = client<typeof Api>(address, { headers: () => ({ cookie }), fetch: server.fetch })
  /** What the server says to it: the code of its refusal, or `done`. */
  const run = async ({ operation }: { operation: string }, input: object) => {
    const response = await server.fetch(post(operation, input, cookie))
    const body = (await response.json()) as any
    return { said: response.ok ? 'done' : (body.code as string), body }
  }
  const whoAmI = async () => (await Auth.fetch(post('auth/WhoAmI', {}, cookie))).json() as Promise<any>
  return { app, run, whoAmI, me: (await answer.json()) as any }
}

let ana: Awaited<ReturnType<typeof enter>>
let records: Readonly<Record<string, ReadonlyArray<Saved>>>
let units: ReadonlyArray<Saved>
const unitNamed = (name: string) => units.find((unit) => unit['name'] === name)!

beforeAll(async () => {
  await addDemo(server.fetch)
  ana = await enter('Ana')
  // With somebody in each unit none can be deleted, so the tries below change nothing.
  units = (await ana.app.ListUnit({ limit: 250 })).items
  for (const { id } of units) {
    await ana.app.CreatePerson({ name: 'Stays', job: '', email: 'stays@example.com', unitId: id as never })
  }
  records = {
    Unit: units,
    Project: (await ana.app.ListProject({ limit: 250 })).items,
    Person: (await ana.app.ListPerson({ limit: 250 })).items,
  }
}, 60_000)
afterAll(() => server.dispose())

const changesOf = ({ create, forms, actions, remove }: Model): ReadonlyArray<Change> =>
  [create, ...forms, ...actions, remove].flatMap((one) => one ?? [])

const isRefused = (said: string) => ['AccessDenied', 'NotFound', 'MissingReference'].includes(said)

/** A new record of each model in one unit. */
const newIn = (id: string): Readonly<Record<string, object>> => ({
  Unit: { name: 'New', kind: 'team', parentId: id },
  Project: { title: 'New one', budget: 1, endsOn: '2027-03-01', unitId: id },
  Person: { name: 'New', job: '', email: 'new@example.com', unitId: id },
})

/** Every button of somebody on every record, beside what the server says when it is pressed. */
const compare = async (name: string) => {
  const { app, run, whoAmI } = await enter(name)
  const all = readModels(JSON.parse(JSON.stringify(Api.outline)), app)
  const offered = new Map<string, Model>()
  const spots = all.flatMap((model) => [
    ...records[model.name]!.map((record) => ({ key: record.id, model, record })),
    ...units.map(({ id }) => ({ key: `${model.name} in ${id}`, model, record: { [model.within!.link]: id } })),
  ])
  const One = ({ at }: { at: number }) => {
    const { key, model, record } = spots[at]!
    offered.set(key, useOffered(model, record))
    return null
  }
  let seen: ReadonlyArray<Model> = []
  const Page = () => {
    seen = useModels(all)
    return spots.map(({ key }, at) => createElement(One, { key, at }))
  }
  const page = draw(() => createElement(OperationsProvider, { whoAmI }, createElement(Page)))
  // The first answers show on the page once the server is quiet.
  await new Promise((resolve) => setTimeout(resolve, 500))
  page.leave()

  const wrong: Array<string> = []
  const count = { offered: 0, hidden: 0 }
  const check = (what: string, isOffered: boolean, said: string) => {
    count[isOffered ? 'offered' : 'hidden'] += 1
    if (isOffered === isRefused(said)) wrong.push(`${what}: ${isOffered ? 'offered' : 'hidden'}, and the server says ${said}`)
  }
  const seenUnits = new Set((await app.ListUnit({ limit: 250 })).items.map(({ id }) => id as string))
  for (const model of all) {
    const visible = seen.find((one) => one.name === model.name)
    const ids = visible ? ((await run(model.list, { limit: 250 })).body.items as ReadonlyArray<Saved>).map(({ id }) => id) : []
    for (const record of records[model.name]!.filter(({ id }) => ids.includes(id))) {
      const mine = offered.get(record.id)!
      const what = String(record['name'] ?? record['title'])
      for (const change of changesOf(model)) {
        if (change === model.create) continue
        const isOffered = changesOf(mine).some(({ key }) => key === change.key)
        // Nobody can delete a unit with somebody in it. For anything else an old revision is refused last.
        const isUnitDelete = change === model.remove && model.name === 'Unit'
        const seenAs = isUnitDelete ? record : { ...record, revision: 99 }
        const { said } = await run(change.operation, change.inputFrom({}, seenAs))
        check(`${change.key} ${what}`, isOffered, said)
      }
      if (model.name !== 'Unit') continue
      const update = mine.forms.find(({ key }) => key === 'update')
      const { said } = await run(app.UpdateUnit, { id: record.id, revision: record.revision, changes: { parentId: record.id } })
      check(`move ${what}`, update?.inputs.some((input) => input.name === 'parentId') ?? false, said)
    }
    for (const { id } of units) {
      // No page asks about a unit that this person does not see.
      if (!seenUnits.has(id)) continue
      const isOffered = visible !== undefined && offered.get(`${model.name} in ${id}`)!.create !== undefined
      const { said, body } = await run(model.create!.operation, newIn(id)[model.name]!)
      check(`add ${model.name} in ${id}`, isOffered, said)
      if (said === 'done') await ana.run(model.remove!.operation, { id: body.id, revision: body.revision })
    }
  }
  expect(wrong).toEqual([])
  return count
}

const give = async (name: string, role: 'manager' | 'guest', unit: string) => {
  const { person, workspace } = (await enter(name)).me
  await Auth.addMember({ personId: person.id, workspaceId: ana.me.workspace.id, role, within: unitNamed(unit).id })
  return () => Auth.removeMember({ personId: person.id, workspaceId: workspace.id, within: unitNamed(unit).id })
}

it('offers each person exactly the buttons that the server accepts', async () => {
  const counts = {
    Ana: await compare('Ana'),
    Cleo: await compare('Cleo'),
    Greta: await compare('Greta'),
  }
  expect(counts.Ana.hidden).toBe(0)
  expect(counts.Cleo.offered).toBe(0)
  expect(counts.Greta.offered).toBeGreaterThan(50)
  // Only taking Berlin itself away: to move it, and to delete it.
  expect(counts.Greta.hidden).toBe(2)
}, 60_000)

it('gives somebody who sees everything and manages Berlin no button outside it', async () => {
  const takeBack = await give('Cleo', 'manager', 'Berlin')
  const { offered, hidden } = await compare('Cleo')
  expect(offered).toBeGreaterThan(50)
  expect(hidden).toBeGreaterThan(50)
  await takeBack()
}, 60_000)

it('keeps two branches of one person apart', async () => {
  const takeBack = [await give('Greta', 'guest', 'London'), await give('Greta', 'manager', 'Berlin Shop')]
  const { hidden } = await compare('Greta')
  expect(hidden).toBeGreaterThan(10)
  for (const one of takeBack) await one()
}, 60_000)
