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

/** Runs one operation with a session's cookie. A new session's cookie comes back. */
const run = async (cookie: string, operation: string, body: object | string = {}) => {
  const response = await fetch(`${address}/api/${operation}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: address, cookie },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  })
  const cookies = response.headers.getSetCookie().map((one) => one.split(';')[0])
  return { status: response.status, body: (await response.json()) as any, cookie: cookies.join('; ') }
}

const read = async (path: string) => (await (await fetch(address + path)).json()) as any

/** Logs in as Ana, who owns the workspace, or Ben, who is a member of it. */
const enter = async (name: string) => {
  const { email, password } = (await read('/demo-people')).find((one: any) => one.name === name)
  return (await run('', 'auth/LogIn', { email, password })).cookie
}

/** A new deal of the first company. */
const addDeal = async (cookie: string) => {
  const { items } = (await run(cookie, 'ListCompany', { limit: 1 })).body
  const deal = { title: 'Menu photos', amount: 2400, companyId: items[0].id, closesOn: '2027-03-01' }
  return run(cookie, 'CreateDeal', deal)
}

it('serves the page from its source, and nothing of the server', async () => {
  const page = await fetch(`${address}/`)
  expect([page.status, await page.text()]).toEqual([200, expect.stringContaining('/main.tsx')])
  for (const file of ['/main.tsx', '/theme.css', '/font/schibsted-grotesk.woff2']) {
    expect((await fetch(address + file)).status).toBe(200)
  }
  const secret = await fetch(`${address}/@fs${import.meta.dirname}/../crm.ts`)
  expect(secret.status).toBe(403)
})

it('gives out what the API offers, and no records without log in', async () => {
  const outline = await read('/outline')
  expect(outline.map(({ name }: any) => name)).toContain('WinDeal')
  expect((await run('', 'ListDeal')).status).toBe(403)
})

it('lets a member add a deal, and only the owner win and delete it', async () => {
  const [ana, ben] = [await enter('Ana'), await enter('Ben')]
  expect((await run(ben, 'ListDeal')).body.items).toHaveLength(16)
  const added = await addDeal(ben)
  expect(added).toMatchObject({ status: 200, body: { title: 'Menu photos', stage: 'lead' } })
  const { id } = added.body
  expect((await run(ben, 'WinDeal', { id, revision: 1 })).status).toBe(403)
  expect((await run(ben, 'DeleteDeal', { id, revision: 1 })).status).toBe(403)
  expect(await run(ana, 'WinDeal', { id, revision: 1 })).toMatchObject({ status: 200, body: { stage: 'won' } })
  expect((await run(ana, 'WinDeal', { id, revision: 1 })).body.code).toBe('Conflict')
  for (const move of ['ProposeDeal', 'WinDeal', 'LoseDeal']) {
    expect((await run(ana, move, { id, revision: 2 })).body.code).toBe('DealClosed')
  }
  expect((await run(ana, 'DeleteDeal', { id, revision: 2 })).body).toEqual({ deleted: id })
})

it('adds up what deals are worth, for whoever may list them', async () => {
  const sums = { aggregates: { proposed: { kind: 'sum', field: 'amount', where: { stage: 'proposal' } } } }
  // Booking system, Course platform, Staff training and Gift vouchers.
  const worth = 28_500 + 41_000 + 6_700 + 2_100
  expect((await run(await enter('Ben'), 'AggregateDeal', sums)).body).toEqual({ proposed: worth })
  expect((await run('', 'AggregateDeal', sums)).status).toBe(403)
})

it('has one currency for a workspace, which only the owner chooses', async () => {
  const [ana, ben] = [await enter('Ana'), await enter('Ben')]
  const { items } = (await run(ben, 'ListMoney')).body
  expect(items).toMatchObject([{ currency: 'USD' }])
  const change = { id: items[0].id, revision: 1, changes: { currency: 'EUR' } }
  expect((await run(ben, 'UpdateMoney', change)).status).toBe(403)
  expect((await run(ana, 'CreateMoney', { currency: 'GBP' })).body.code).toBe('NotUnique')
  expect((await run(ana, 'UpdateMoney', change)).body).toMatchObject({ currency: 'EUR' })
})

it('sends a refusal also when it comes before the whole body was read', async () => {
  expect((await run(await enter('Ana'), 'ListDeal', ' '.repeat(3_000_000))).status).toBe(413)
})

it('gives somebody new a workspace of their own, and nothing of the others', async () => {
  const [deal] = (await run(await enter('Ana'), 'ListDeal', { limit: 1 })).body.items
  const zoe = await run('', 'auth/SignUp', {
    name: 'Zoe',
    email: 'zoe@example.com',
    password: 'zoe-has-a-password',
  })
  expect(zoe.body.workspace.name).toBe("Zoe's workspace")
  expect((await run(zoe.cookie, 'ListDeal')).body.items).toEqual([])
  const theirs = { id: deal.id, revision: deal.revision }
  expect((await run(zoe.cookie, 'WinDeal', theirs)).body.code).toBe('NotFound')
  await run(zoe.cookie, 'auth/LogOut')
  expect((await run(zoe.cookie, 'ListDeal')).status).toBe(403)
})
