import { DatabaseSync } from 'node:sqlite'
import { AccessEvidence } from '@ta-sdk/core'
import { auth, type AuthOptions } from '@ta-sdk/auth'
import * as Effect from 'effect/Effect'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const ana = { name: 'Ana', email: 'ana@example.com', password: 'correct horse' }
const login = { email: ana.email, password: ana.password }
const start = async (options: Partial<Pick<AuthOptions, 'address' | 'path'>> = {}) => {
  const database = new DatabaseSync(':memory:')
  const Auth = auth({
    database,
    secret: 'a-secret-only-for-tests-0123456789-abcdef',
    address: 'https://crm.example',
    roles: { owner: ['ListDeal', 'WinDeal'], member: ['ListDeal'] },
    ...options,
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
      Effect.flatMap(AccessEvidence, ({ resolve }) => resolve({ cookie })).pipe(
        Effect.provide(Auth.evidence),
      ),
    )
  return { Auth, database, browser, evidence }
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

describe('when something goes wrong', () => {
  it('names the email that only Better Auth refuses', async () => {
    const { call } = (await start()).browser()
    for (const email of ['zoé@example.com', 'zoe..x@example.com', 'a@b.c', 'zoe@example.com,']) {
      for (const [operation, input] of [['SignUp', { ...ana, email }], ['LogIn', { ...login, email }]] as const) {
        expect((await call(operation, input)).body, email).toMatchObject({
          code: 'InvalidInput',
          detail: 'email: Expected an email address',
        })
      }
    }
  })

  it('stops reading a body that is too large', async () => {
    const { Auth } = await start()
    let pulled = 0
    const endless = new ReadableStream({
      pull: (to) => {
        pulled += 1
        to.enqueue(new Uint8Array(4096).fill(32))
      },
    })
    const request = new Request('https://crm.example/api/auth/LogIn', {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: 'https://crm.example' },
      body: endless,
      duplex: 'half',
    } as RequestInit)
    const response = await Auth.fetch(request)
    expect([response.status, (await response.json()).code]).toEqual([413, 'BodyTooLarge'])
    expect(pulled).toBeLessThan(10)
  })

  it('does not say you are logged out while the session still works', async () => {
    const { browser, database } = await start()
    const { call } = browser()
    await call('SignUp', ana)
    database.exec("create trigger keep before delete on session begin select raise(abort, 'no'); end")
    const failed = await call('LogOut')
    expect(failed).toMatchObject({ status: 500, body: { message: 'Something went wrong.' }, set: [] })
    expect((await call('WhoAmI')).status).toBe(200)
    database.exec('drop trigger keep')
    expect((await call('LogOut')).status).toBe(200)
  })

  it('says the email is taken when another process was first', async () => {
    const { Auth, browser } = await start()
    await browser().call('SignUp', ana)
    const { internalAdapter } = await Auth.native.$context
    vi.spyOn(internalAdapter, 'findUserByEmail').mockResolvedValueOnce(null)
    expect((await browser().call('SignUp', { ...ana, email: 'Ana@Example.com' })).body.code).toBe('EmailTaken')
  })

  it('keeps one membership when two calls add the same person', async () => {
    const { Auth, browser } = await start()
    const { workspace } = (await browser().call('SignUp', ana)).body
    const ben = { name: 'Ben', email: 'ben@example.com', password: 'ben has a password' }
    const { person } = (await browser().call('SignUp', ben)).body
    const add = () => Auth.addMember({ personId: person.id, workspaceId: workspace.id, role: 'member' })
    await Promise.all([add(), add(), add()])
    const { adapter } = await Auth.native.$context
    const where = [
      { field: 'userId', value: person.id },
      { field: 'organizationId', value: workspace.id },
    ]
    expect(await adapter.findMany({ model: 'member', where })).toHaveLength(1)
  })

  it('refuses an address or a path it cannot use', async () => {
    for (const address of ['https://crm.example/app', 'crm.example', { hosts: [] }]) {
      await expect(start({ address })).rejects.toThrow(TypeError)
    }
    await expect(start({ path: '/account/' })).rejects.toThrow(TypeError)
  })
})

describe('an app with several hosts', () => {
  const post = (host: string, operation: string, input: object, cookie = '') =>
    new Request(`https://${host}/api/auth/${operation}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: `https://${host}`, host, cookie },
      body: JSON.stringify(input),
    })

  it('sends its cookie over HTTPS only, unless every host is this machine', async () => {
    const { Auth } = await start({ address: { hosts: ['*.crm.example', 'localhost:*'] } })
    const [cookie = ''] = (await Auth.fetch(post('acme.crm.example', 'SignUp', ana))).headers.getSetCookie()
    expect(cookie).toMatch(/^__Secure-.*; Secure/i)
    const local = await start({ address: { hosts: ['localhost:*', '127.0.0.1:*'] } })
    const [plain = ''] = (await local.Auth.fetch(post('localhost:3000', 'SignUp', ana))).headers.getSetCookie()
    expect(plain).not.toMatch(/secure/i)
  })

  it('knows who is calling without a host, and lets no unlisted page in', async () => {
    const { Auth, evidence } = await start({ address: { hosts: ['*.crm.example'] } })
    const signed = await Auth.fetch(post('acme.crm.example', 'SignUp', ana))
    const cookie = signed.headers.getSetCookie()[0]!.split(';')[0]!
    expect(await evidence(cookie)).toBeDefined()
    expect(await evidence('')).toBeUndefined()
    expect((await Auth.fetch(post('evil.example', 'WhoAmI', {}))).status).toBe(401)
    const refused = await Auth.fetch(post('evil.example', 'LogIn', login))
    expect([refused.status, (await refused.json()).code]).toEqual([403, 'AccessDenied'])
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
