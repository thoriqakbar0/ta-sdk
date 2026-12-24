import { afterAll, beforeAll, expect, it } from 'vitest'
import { addDemo, people } from '../demo.ts'
import { Api, App, Auth } from '../organisation.ts'

const server = Api.serve(App)
beforeAll(() => addDemo(server.fetch), 60_000)
afterAll(() => server.dispose())

/** Logs in as one of the demo people, and runs operations as them. */
const enter = async (name: string) => {
  const { email, password } = people.find((one) => one.name === name)!
  const post = (path: string, body: object, cookie = '') =>
    new Request(`http://localhost:1/api/${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: 'http://localhost:1', cookie },
      body: JSON.stringify(body),
    })
  const answer = await Auth.fetch(post('auth/LogIn', { email, password }))
  const cookie = answer.headers.getSetCookie().map((one) => one.split(';')[0]).join('; ')
  const run = async (operation: string, body: object = {}) => {
    const response = await server.fetch(post(operation, body, cookie))
    return { status: response.status, body: (await response.json()) as any }
  }
  return {
    me: (await answer.json()) as any,
    run,
    whoAmI: async () => (await Auth.fetch(post('auth/WhoAmI', {}, cookie))).json() as Promise<any>,
    names: async () => (await run('ListUnit', { orderBy: { name: 'asc' } })).body.items.map(({ name }: any) => name),
    count: async (model: string) =>
      (await run(`Aggregate${model}`, { aggregates: { all: { kind: 'count' } } })).body.all,
    unit: async (name: string) => (await run('ListUnit', { where: { name } })).body.items[0],
  }
}

const inBerlin = ['Berlin', 'Berlin Repairs', 'Berlin Shop', 'Checkout', 'Window Display']

it('shows Greta Berlin and all below it, and Ana everything', async () => {
  const [greta, ana] = [await enter('Greta'), await enter('Ana')]
  const berlin = await ana.unit('Berlin')
  expect(greta.me).toMatchObject({ grants: [], branches: [{ role: 'manager', within: berlin.id }] })
  expect(greta.me).not.toHaveProperty('role')
  expect(await greta.names()).toEqual(inBerlin)
  expect([await greta.count('Project'), await greta.count('Person')]).toEqual([6, 7])
  expect([await ana.count('Project'), await ana.count('Person')]).toEqual([17, 19])
})

it('answers Greta about London as about a unit that never existed', async () => {
  const [greta, ana] = [await enter('Greta'), await enter('Ana')]
  const { id, revision } = await ana.unit('London')
  const about = async (id: string) => [
    await greta.run('ListUnit', { where: { id } }),
    await greta.run('ListProject', { where: { unitId: { within: id } } }),
    await greta.run('UpdateUnit', { id, revision, changes: { name: 'Mine' } }),
    await greta.run('ConfigureUnit', { id, revision, input: { currency: 'EUR' } }),
    await greta.run('DeleteUnit', { id, revision }),
    await greta.run('CreateProject', { title: 'Mine', budget: 1, endsOn: '2027-03-01', unitId: id }),
  ]
  const answers = await about(id)
  expect(answers).toEqual(await about('unit_none'))
  expect(answers.map(({ status }) => status)).toEqual([200, 200, 404, 404, 404, 422])
})

it('lets Greta decide about Berlin, and not where it stands', async () => {
  const greta = await enter('Greta')
  const { id, revision } = await greta.unit('Berlin')
  const set = await greta.run('ConfigureUnit', { id, revision, input: { holidayDays: 30 } })
  expect(set.body).toMatchObject({ holidayDays: 30 })
  expect((await greta.run('DeleteUnit', { id, revision: set.body.revision })).status).toBe(403)
})

it('follows a unit that moves away, and ends when the role is taken back', async () => {
  const [greta, ana] = [await enter('Greta'), await enter('Ana')]
  const { id, revision } = await ana.unit('Berlin Shop')
  const { id: parentId } = await ana.unit('London')
  expect((await ana.run('UpdateUnit', { id, revision, changes: { parentId } })).status).toBe(200)
  expect(await greta.names()).toEqual(['Berlin', 'Berlin Repairs'])

  const { person, workspace, branches } = greta.me
  await Auth.removeMember({ personId: person.id, workspaceId: workspace.id, within: branches[0].within })
  for (const operation of ['ListUnit', 'ListProject', 'ListPerson']) {
    expect((await greta.run(operation)).status).toBe(403)
  }
  expect(await greta.whoAmI()).toMatchObject({ workspace, grants: [], branches: [] })
})
