import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { createInterface } from 'node:readline'
import { afterAll, beforeAll, expect, it } from 'vitest'

const { PORT: _, ...env } = process.env
const server = spawn(process.execPath, ['server.ts'], {
  cwd: `${import.meta.dirname}/..`,
  env,
  stdio: ['ignore', 'pipe', 'inherit'],
})
const exited = once(server, 'exit')
let address = ''

beforeAll(async () => {
  const first = await createInterface({ input: server.stdout })[Symbol.asyncIterator]().next()
  address = /http:\/\/localhost:\d+/.exec(String(first.value))![0]
}, 60_000)

afterAll(async () => {
  server.kill('SIGINT')
  expect(await exited).toEqual([0, null])
}, 20_000)

const run = async (cookie: string, operation: string, body: object = {}) => {
  const response = await fetch(`${address}/api/${operation}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: address, cookie },
    body: JSON.stringify(body),
  })
  const cookies = response.headers.getSetCookie().map((one) => one.split(';')[0])
  return { status: response.status, body: (await response.json()) as any, cookie: cookies.join('; ') }
}

/** Logs in as Ana, the owner, Ben, a member, Cleo, a guest, or Greta, who manages Berlin. */
const enter = async (name: string) => {
  const response = await fetch(`${address}/demo-people`)
  const people = (await response.json()) as any
  const { email, password } = people.find((one: any) => one.name === name)
  return (await run('', 'auth/LogIn', { email, password })).cookie
}

const unitNamed = async (cookie: string, name: string) =>
  (await run(cookie, 'ListUnit', { where: { name } })).body.items[0]

/** How many records of a model match, as the pages ask it. */
const count = (cookie: string, model: string, { where }: { where: object }) =>
  run(cookie, `Aggregate${model}`, { where, aggregates: { all: { kind: 'count' } } })

it('opens with five levels, and counts a whole branch', async () => {
  const ana = await enter('Ana')
  const { items } = (await run(ana, 'ListUnit')).body
  const line = []
  let unit = items.find(({ name }: any) => name === 'Window Display')
  while (unit) {
    line.push(unit.name)
    unit = items.find(({ id }: any) => id === unit.parentId)
  }
  expect(line).toEqual(['Window Display', 'Berlin Shop', 'Berlin', 'Europe', 'Aster Group'])

  const berlin = await unitNamed(ana, 'Berlin')
  const inBerlin = { where: { unitId: { within: berlin.id } } }
  expect((await count(ana, 'Project', inBerlin)).body).toEqual({ all: 6 })
  expect((await count(ana, 'Person', inBerlin)).body).toEqual({ all: 7 })
  expect((await count(ana, 'Project', { where: { unitId: berlin.id } })).body).toEqual({ all: 1 })
})

it('gives each role only its part', async () => {
  const [ben, cleo] = [await enter('Ben'), await enter('Cleo')]
  const { id, revision } = await unitNamed(ben, 'Lisbon')
  const project = { title: 'Open the shop', unitId: id, budget: 5000, endsOn: '2027-03-01' }
  expect((await run(ben, 'CreateProject', project)).status).toBe(200)
  const configured = await run(ben, 'ConfigureUnit', { id, revision, input: { remoteWork: false } })
  expect(configured.status).toBe(403)
  expect((await run(ben, 'UpdateUnit', { id, revision, changes: { name: 'Porto' } })).status).toBe(403)

  expect((await count(cleo, 'Project', { where: { unitId: { within: id } } })).body).toEqual({ all: 1 })
  expect((await run(cleo, 'ListPerson')).status).toBe(403)
  expect((await run(cleo, 'CreateProject', project)).status).toBe(403)
})

it('sets one setting, leaves the others, and follows again', async () => {
  const ana = await enter('Ana')
  const { id, revision } = await unitNamed(ana, 'Toronto')
  const set = await run(ana, 'ConfigureUnit', { id, revision, input: { currency: 'GBP' } })
  expect(set.body).toMatchObject({ currency: 'GBP', holidayDays: 22, remoteWork: null })
  const again = { id, revision: set.body.revision, input: { currency: null } }
  expect((await run(ana, 'ConfigureUnit', again)).body).toMatchObject({ currency: null, holidayDays: 22 })
  expect((await run(ana, 'ConfigureUnit', again)).body.code).toBe('Conflict')
  // The form of a unit cannot slip a setting in.
  const slipped = { id, revision: set.body.revision + 1, changes: { currency: 'EUR' } }
  expect((await run(ana, 'UpdateUnit', slipped)).body.code).toBe('InvalidInput')
})

it('refuses in words to move a unit under itself, or to delete one with something below it', async () => {
  const ana = await enter('Ana')
  const { id, revision } = await unitNamed(ana, 'Europe')
  const { id: parentId } = await unitNamed(ana, 'Window Display')
  const moved = await run(ana, 'UpdateUnit', { id, revision, changes: { parentId } })
  expect(moved.body).toMatchObject({ code: 'UnderItself', next: expect.stringMatching(/not below/) })
  const deleted = await run(ana, 'DeleteUnit', { id, revision })
  expect(deleted.body).toMatchObject({ code: 'StillReferenced', message: expect.stringMatching(/\w+ \w+/) })
})

it('lets Ana move Greta from Berlin to one shop, and nobody else decide about roles', async () => {
  const [ana, greta] = [await enter('Ana'), await enter('Greta')]
  const [berlin, shop, london] = [await unitNamed(ana, 'Berlin'), await unitNamed(ana, 'Berlin Shop'), await unitNamed(ana, 'London')]
  const members = async (cookie: string) => (await run(cookie, 'auth/ListMembers')).body.members as ReadonlyArray<any>
  const branchesOf = (all: ReadonlyArray<any>, name: string) => all.find(({ person }) => person.name === name).branches
  const before = await members(ana)
  expect(before.map(({ person, role }) => [person.name, role])).toEqual([
    ['Ana', 'owner'],
    ['Ben', 'member'],
    ['Cleo', 'guest'],
    ['Greta', undefined],
  ])
  const personId = before.find(({ person }) => person.name === 'Greta').person.id

  // Greta may do everything in Berlin, except decide who else may.
  for (const [cookie, within] of [[greta, berlin.id], [await enter('Ben'), berlin.id], [await enter('Cleo'), london.id]]) {
    expect((await run(cookie, 'auth/ListMembers')).status).toBe(403)
    expect((await run(cookie, 'auth/AddMember', { personId, role: 'manager', within })).status).toBe(403)
    expect((await run(cookie, 'auth/RemoveMember', { personId, within })).status).toBe(403)
  }

  const manager = { personId, role: 'manager' }
  const given = await run(ana, 'auth/AddMember', { ...manager, within: shop.id })
  expect(branchesOf(given.body.members, 'Greta')).toHaveLength(2)
  const taken = await run(ana, 'auth/RemoveMember', { personId, within: berlin.id })
  expect(branchesOf(taken.body.members, 'Greta')).toEqual([{ role: 'manager', within: shop.id }])
  const seen = (await run(greta, 'ListUnit', { orderBy: { name: 'asc' } })).body.items
  expect(seen.map(({ name }: any) => name)).toEqual(['Berlin Shop', 'Checkout', 'Window Display'])
  expect((await run(greta, 'ListUnit', { where: { id: berlin.id } })).body.items).toEqual([])

  // Different roles in different places do not add up: she only looks at London.
  await run(ana, 'auth/AddMember', { personId, role: 'guest', within: london.id })
  const rename = ({ id, revision, name }: any) => run(greta, 'UpdateUnit', { id, revision, changes: { name } })
  expect((await rename(shop)).status).toBe(200)
  expect((await rename(london)).status).toBe(404)
  await run(ana, 'auth/RemoveMember', { personId, within: london.id })

  await run(ana, 'auth/AddMember', { ...manager, within: berlin.id })
  const back = await run(ana, 'auth/RemoveMember', { personId, within: shop.id })
  expect(back.body.members).toEqual(before)
})

it('gives somebody new an empty workspace', async () => {
  const person = { name: 'Zoe', email: 'zoe@example.com', password: 'zoe-has-a-password' }
  const { cookie } = await run('', 'auth/SignUp', person)
  expect((await run(cookie, 'ListUnit')).body.items).toEqual([])
  const { id } = await unitNamed(await enter('Ana'), 'Europe')
  // The ID of a unit elsewhere finds nothing, and does not tell that it exists.
  const theirs = await count(cookie, 'Project', { where: { unitId: { within: id } } })
  expect(theirs.body).toEqual({ all: 0 })
})
