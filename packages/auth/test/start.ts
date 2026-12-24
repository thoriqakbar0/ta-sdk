import { AccessEvidence } from '@ta-sdk/core'
import { auth, type AuthOptions } from '@ta-sdk/auth'
import * as Effect from 'effect/Effect'

export const ana = { name: 'Ana', email: 'ana@example.com', password: 'correct horse' }
export const login = { email: ana.email, password: ana.password }

/** An app with log in on this database, and browsers to open it with. */
export const start = (
  database: AuthOptions['database'],
  options: Partial<Pick<AuthOptions, 'address' | 'path'>> = {},
) => startWith(database, { roles: { owner: ['ListDeal', 'WinDeal'], member: ['ListDeal'] }, ...options })

/** The same with roles of its own. */
export const startWith = async <const R extends AuthOptions['roles']>(
  database: AuthOptions['database'],
  options: Pick<AuthOptions<R>, 'roles'> & Partial<Pick<AuthOptions, 'address' | 'path'>>,
) => {
  const Auth = auth<R>({
    database,
    secret: 'a-secret-only-for-tests-0123456789-abcdef',
    address: 'https://crm.example',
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
  return { Auth, browser, evidence }
}
