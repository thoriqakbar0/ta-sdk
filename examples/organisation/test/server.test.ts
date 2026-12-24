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

/** Logs in as Ana, the owner, Ben, a member, or Cleo, a guest. */
const enter = async (name: string) => {
  const response = await fetch(`${address}/demo-people`)
  const people = (await response.json()) as any
  const { email, password } = people.find((one: any) => one.name === name)
  return (await run('', 'auth/LogIn', { email, password })).cookie
}

const unitNamed = async (cookie: string, name: string) =>
  (await run(cookie, 'ListUnit', { where: { name } })).body.items[0]

it('opens with five levels, and counts a whole branch', async () => {
  const ana = await enter('Ana')
  const names = ['Window Display', 'Berlin Shop', 'Berlin', 'Europe', 'Aster Group']
  let parentId: string | null = (await unitNamed(ana, names[0]!)).id
  for (const name of names) {
    const { items } = (await run(ana, 'ListUnit', { where: { id: parentId } })).body
    expect(items[0].name).toBe(name)
    parentId = items[0].parentId
  }
  expect(parentId).toBeNull()

  const berlin = await unitNamed(ana, 'Berlin')
  const inBerlin = { where: { unitId: { within: berlin.id } } }
  expect((await run(ana, 'CountProject', inBerlin)).body).toEqual({ count: 6 })
  expect((await run(ana, 'CountPerson', inBerlin)).body).toEqual({ count: 7 })
  expect((await run(ana, 'CountProject', { where: { unitId: berlin.id } })).body).toEqual({ count: 1 })
})

it('gives each role only its part', async () => {
  const [ben, cleo] = [await enter('Ben'), await enter('Cleo')]
  const { id, revision } = await unitNamed(ben, 'Lisbon')
  const project = { title: 'Open the shop', unitId: id, budget: 5000, endsOn: '2027-03-01' }
  expect((await run(ben, 'CreateProject', project)).status).toBe(200)
  const configured = await run(ben, 'ConfigureUnit', { id, revision, input: { remoteWork: false } })
  expect(configured.status).toBe(403)
  expect((await run(ben, 'UpdateUnit', { id, revision, changes: { name: 'Porto' } })).status).toBe(403)

  expect((await run(cleo, 'CountProject', { where: { unitId: { within: id } } })).body).toEqual({ count: 1 })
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

it('gives somebody new an empty workspace', async () => {
  const person = { name: 'Zoe', email: 'zoe@example.com', password: 'zoe-has-a-password' }
  const { cookie } = await run('', 'auth/SignUp', person)
  expect((await run(cookie, 'ListUnit')).body.items).toEqual([])
  const { id } = await unitNamed(await enter('Ana'), 'Europe')
  // The ID of a unit elsewhere finds nothing, and does not tell that it exists.
  const theirs = await run(cookie, 'CountProject', { where: { unitId: { within: id } } })
  expect(theirs.body).toEqual({ count: 0 })
})
