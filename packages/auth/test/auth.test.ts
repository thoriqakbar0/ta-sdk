import { DatabaseSync } from 'node:sqlite'
import { AccessEvidence } from '@ta-sdk/core'
import { auth } from '@ta-sdk/auth'
import * as Effect from 'effect/Effect'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const ana = { name: 'Ana', email: 'ana@example.com', password: 'correct horse' }
const login = { email: ana.email, password: ana.password }
const start = async () => {
  const Auth = auth({
    database: new DatabaseSync(':memory:'),
    secret: 'a-secret-only-for-tests-0123456789-abcdef',
    address: 'https://crm.example',
    roles: { owner: ['ListDeal', 'WinDeal'], member: ['ListDeal'] },
  })
  await Auth.createTables()
  /** One browser: it keeps the cookies it is given. */
  const browser = () => {
    let jar = new Map<string, string>()
    const cookie = () => [...jar].map(([name, value]) => `${name}=${value}`).join('; ')
    const call = async (operation: string, input: unknown = {}, headers: Record<string, string> = {}) => {
      const response = await Auth.fetch(
        new Request(`https://crm.example/api/auth/${operation}`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', origin: 'https://crm.example', cookie: cookie(), ...headers },
          body: JSON.stringify(input),
        }),
      )
      for (const set of response.headers.getSetCookie()) {
        const [, name = '', value = ''] = /^([^=]+)=([^;]*)/.exec(set) ?? []
        if (/max-age=0/i.test(set)) jar.delete(name)
        else jar.set(name, value)
      }
      return { status: response.status, body: (await response.json()) as any, set: response.headers.getSetCookie() }
    }
    return { call, cookie, use: (cookies: string) => (jar = new Map(cookies.split('; ').map((one) => one.split(/=(.*)/s) as [string, string]))) }
  }
  const evidence = (cookie: string) =>
    Effect.runPromise(
      Effect.flatMap(AccessEvidence, ({ resolve }) => resolve({ cookie, host: 'crm.example' })).pipe(
        Effect.provide(Auth.evidence),
      ),
    )
  return { Auth, browser, evidence }
}

beforeEach(() => void vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-24T09:00:00Z') }))
afterEach(() => void vi.useRealTimers())
const wait = (minutes: number) => vi.setSystemTime(Date.now() + minutes * 60_000)

describe('sign-up and log in', () => {
  it('makes a workspace that only its owner enters', async () => {
    const { browser, evidence } = await start()
    const [one, two] = [browser(), browser()]
    const signed = await one.call('SignUp', ana)
    expect(signed).toMatchObject({
      status: 200,
      body: {
        person: { name: 'Ana', email: 'ana@example.com' },
        workspace: { name: "Ana's workspace" },
        role: 'owner',
        grants: ['ListDeal', 'WinDeal'],
      },
    })
    expect((await one.call('WhoAmI')).body).toEqual(signed.body)
    // The page never holds the secret half of a session, and scripts cannot read its cookie.
    expect(JSON.stringify(signed.body)).not.toContain('token')
    expect(signed.set.join()).toMatch(/__Secure-.*HttpOnly.*SameSite=Lax/i)

    const ben = await two.call('SignUp', { ...ana, name: 'Ben', email: 'ben@example.com' })
    expect(ben.body.workspace.id).not.toBe(signed.body.workspace.id)
    expect(await evidence(two.cookie())).toEqual({
      actor: { id: ben.body.person.id, scope: ben.body.workspace.id },
      grants: new Set(['ListDeal', 'WinDeal']),
    })
    // The same workspace again, from another browser.
    expect((await browser().call('LogIn', login)).body).toEqual(signed.body)
  })

  it('refuses in plain words, and does not say whether an email is known', async () => {
    const { browser } = await start()
    const { call } = browser()
    await call('SignUp', ana)
    const wrong = await call('LogIn', { ...login, password: 'wrong password' })
    expect(wrong).toMatchObject({ status: 401, body: { code: 'WrongEmailOrPassword' } })
    expect((await call('LogIn', { ...login, email: 'nobody@example.com' })).body).toEqual(wrong.body)
    expect((await call('SignUp', ana)).body.code).toBe('EmailTaken')
    expect((await call('SignUp', { name: '', email: 'ana', password: 'short', role: 'owner' })).body).toMatchObject({
      code: 'InvalidInput',
      detail:
        'role: Not accepted here\nname: Expected 1 to 100 characters\n' +
        'email: Expected an email address\npassword: Expected 8 to 128 characters',
    })
  })

  it('answers only its own page, and only four operations', async () => {
    const { Auth, browser } = await start()
    const { call, cookie } = browser()
    await call('SignUp', ana)
    const other = { origin: 'https://evil.example' }
    expect((await call('LogIn', login, other)).body.code).toBe('AccessDenied')
    expect((await call('LogOut', {}, other)).body.code).toBe('AccessDenied')
    expect((await call('WhoAmI')).status).toBe(200)
    expect((await call('LogIn', login, { 'content-type': 'text/plain' })).body.code).toBe('InvalidInput')
    for (const route of ['get-session', 'organization/create', 'sign-in/email', 'constructor', '']) {
      expect((await call(route)).status).toBe(404)
    }
    const get = new Request('https://crm.example/api/auth/WhoAmI', { headers: { cookie: cookie() } })
    expect((await Auth.fetch(get)).status).toBe(404)
  })
})

describe('a session', () => {
  it('ends on the server at log out, so a copied cookie is worth nothing', async () => {
    const { browser, evidence } = await start()
    const [here, elsewhere] = [browser(), browser()]
    await here.call('SignUp', ana)
    await elsewhere.call('LogIn', login)
    const copied = here.cookie()
    expect((await here.call('LogOut')).body).toEqual({ loggedOut: true })
    expect(here.cookie()).toBe('')
    expect(await evidence(copied)).toBeUndefined()
    const thief = browser()
    thief.use(copied)
    expect((await thief.call('WhoAmI')).body.code).toBe('NotLoggedIn')
    // Other devices stay logged in, and logging out twice is fine.
    expect((await elsewhere.call('WhoAmI')).status).toBe(200)
    expect((await here.call('LogOut')).status).toBe(200)
  })

  it('ends after an hour without a call, and a day after log in at the latest', async () => {
    const { browser, evidence } = await start()
    const { call, cookie } = browser()
    await call('SignUp', ana)
    for (let passed = 0; passed < 23.5 * 60; passed += 50) {
      expect(await evidence(cookie()), `after ${passed} minutes`).toBeDefined()
      wait(50)
    }
    wait(30)
    expect(await evidence(cookie())).toBeUndefined()

    await call('LogIn', login)
    wait(61)
    expect(await evidence(cookie())).toBeUndefined()
    expect((await call('WhoAmI')).body.code).toBe('NotLoggedIn')
  })

  it('has the role of now, and nothing once the person is removed', async () => {
    const { Auth, browser, evidence } = await start()
    const { call, cookie } = browser()
    const { workspace, person } = (await call('SignUp', ana)).body
    const { adapter } = await Auth.native.$context
    const where = [
      { field: 'userId', value: person.id },
      { field: 'organizationId', value: workspace.id },
    ]
    const roleTo = (role: string) => adapter.update({ model: 'member', where, update: { role } })
    await roleTo('member')
    expect((await evidence(cookie()))?.grants).toEqual(new Set(['ListDeal']))
    await roleTo('toString')
    expect((await evidence(cookie()))?.grants).toEqual(new Set())
    await adapter.delete({ model: 'member', where })
    expect(await evidence(cookie())).toBeUndefined()
  })

  it('opens the workspace joined last at the next log in', async () => {
    const { Auth, browser } = await start()
    const [one, two] = [browser(), browser()]
    const { workspace } = (await one.call('SignUp', ana)).body
    const zoe = { name: 'Zoe', email: 'zoe@example.com', password: 'zoe has a password' }
    const { person } = (await two.call('SignUp', zoe)).body
    wait(1)
    await Auth.addMember({ personId: person.id, workspaceId: workspace.id, role: 'owner' })
    // A second time changes the role, and adds nothing.
    await Auth.addMember({ personId: person.id, workspaceId: workspace.id, role: 'member' })
    // @ts-expect-error No such role.
    const misspelled: Parameters<typeof Auth.addMember>[0] = { personId: '', workspaceId: '', role: 'membr' }
    expect(misspelled.role).toBe('membr')
    expect((await two.call('WhoAmI')).body.workspace.name).toBe("Zoe's workspace")
    const again = await two.call('LogIn', { email: zoe.email, password: zoe.password })
    expect(again.body).toMatchObject({ workspace, role: 'member', grants: ['ListDeal'] })
  })

  it('cannot be made up', async () => {
    const { browser, evidence } = await start()
    const { call, cookie } = browser()
    await call('SignUp', ana)
    expect(await evidence('')).toBeUndefined()
    expect(await evidence(cookie().replace(/.{6}$/, 'AAAAAA'))).toBeUndefined()
  })
})
