import { AccessEvidence, type CallTypes, type PublicError } from '@ta-sdk/core'
import { type BetterAuthOptions, betterAuth } from 'better-auth'
import { getMigrations } from 'better-auth/db/migration'
import { organization } from 'better-auth/plugins'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'

const minute = 60
const hour = 60 * minute

/** Who is logged in, and what they may do in their workspace. */
export interface Me {
  readonly person: { readonly id: string; readonly name: string; readonly email: string }
  readonly workspace: { readonly id: string; readonly name: string }
  readonly role: string
  /** The operations this person may run, such as `WinDeal`. */
  readonly grants: ReadonlyArray<string>
}

type Credentials = { readonly email: string; readonly password: string }
type EntryCode = 'InvalidInput' | 'AccessDenied' | 'TooManyTries'

/** What `client<typeof Auth>` from `@ta-sdk/interop/client` can call. */
type Calls = {
  readonly SignUp: CallTypes<Credentials & { readonly name: string }, Me, EntryCode | 'EmailTaken'>
  readonly LogIn: CallTypes<Credentials, Me, EntryCode | 'WrongEmailOrPassword'>
  readonly LogOut: CallTypes<{}, { readonly loggedOut: true }, 'AccessDenied'>
  readonly WhoAmI: CallTypes<{}, Me, 'NotLoggedIn'>
}

type Roles = { readonly owner: ReadonlyArray<string> } & Readonly<Record<string, ReadonlyArray<string>>>

export interface AuthOptions<R extends Roles = Roles> {
  /** Where people, sessions and workspaces are kept: a D1 binding, or `DatabaseSync` of `node:sqlite`. */
  readonly database: NonNullable<BetterAuthOptions['database']>
  /** Signs the cookies. At least 32 random characters. A new one logs everybody out. */
  readonly secret: string
  /** The address people open, such as `https://crm.example`. A list of hosts when it has several. */
  readonly address: string | { readonly hosts: ReadonlyArray<string> }
  /** The operations each role may run. Who signs up is the `owner` of a new workspace. */
  readonly roles: R
  /** Where the four operations live. `/api/auth` when left out. */
  readonly path?: string
}

interface Membership<R> {
  readonly personId: string
  readonly workspaceId: string
  readonly role: keyof R & string
}

const refusals = {
  NotLoggedIn: [401, 'You are not logged in.', 'Log in, then try again.'],
  WrongEmailOrPassword: [401, 'The email or the password is wrong.', 'Check both, then try again.'],
  EmailTaken: [422, 'Somebody already signed up with this email.', 'Log in instead.'],
  TooManyTries: [429, 'There were too many tries.', 'Wait a minute, then try again.'],
  AccessDenied: [403, 'This page may not log you in.', "Open the app at its own address, then try again."],
  InvalidInput: [400, 'The input does not fit this operation.', 'Fix what `detail` names, then call again.'],
  UnknownOperation: [404, 'No operation is offered at this path.', 'Use POST and SignUp, LogIn, LogOut or WhoAmI.'],
} as const satisfies Record<string, readonly [number, string, string]>

const reply = (status: number, body: object, from?: Response) => {
  const headers = new Headers({ 'content-type': 'application/json', 'cache-control': 'no-store' })
  for (const cookie of from?.headers.getSetCookie() ?? []) headers.append('set-cookie', cookie)
  return new Response(JSON.stringify(body), { status, headers })
}

const refuse = (code: keyof typeof refusals, detail?: string) => {
  const [status, message, next] = refusals[code]
  const body: PublicError = { code, message, next, ...(detail ? { detail } : {}) }
  return reply(status, body)
}

/** What to say when Better Auth says no. Anything else is a fault of the app. */
const codes: Readonly<Record<string, keyof typeof refusals>> = {
  INVALID_EMAIL_OR_PASSWORD: 'WrongEmailOrPassword',
  USER_ALREADY_EXISTS: 'EmailTaken',
  USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL: 'EmailTaken',
  INVALID_ORIGIN: 'AccessDenied',
  MISSING_OR_NULL_ORIGIN: 'AccessDenied',
  CROSS_SITE_NAVIGATION_LOGIN_BLOCKED: 'AccessDenied',
}

const rules: Readonly<Record<string, readonly [fits: (text: string) => boolean, expected: string]>> = {
  name: [(text) => text.trim() !== '' && text.length <= 100, '1 to 100 characters'],
  email: [(text) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(text) && text.length <= 254, 'an email address'],
  password: [(text) => text.length >= 8 && text.length <= 128, '8 to 128 characters'],
}

/** What is wrong with the input, one line for each field, or nothing. */
const mistakesIn = (input: object, wanted: ReadonlyArray<string>): string =>
  [
    ...Object.keys(input)
      .filter((key) => !wanted.includes(key))
      .map((key) => `${key}: Not accepted here`),
    ...wanted.flatMap((key) => {
      const [fits, expected] = rules[key]!
      const value = (input as Record<string, unknown>)[key]
      return typeof value === 'string' && fits(value) ? [] : [`${key}: Expected ${expected}`]
    }),
  ].join('\n')

/**
 * Sign-up, log in and log out, built on Better Auth. `fetch` answers `SignUp`,
 * `LogIn`, `LogOut` and `WhoAmI`, and `evidence` tells the rest of the app who is
 * calling and what they may do. Both ask the database every time, so a session
 * that ended or a role that changed counts from the next call on.
 *
 * A session ends 24 hours after log in, or after an hour without a call.
 *
 * @experimental
 */
export const auth = <const R extends Roles>({
  database,
  secret,
  address,
  roles,
  path = '/api/auth',
}: AuthOptions<R>) => {
  if (secret.length < 32) throw new TypeError('auth needs a secret of at least 32 characters.')
  const options = {
    database,
    secret,
    baseURL: typeof address === 'string' ? address : { allowedHosts: [...address.hosts] },
    basePath: path,
    telemetry: { enabled: false },
    emailAndPassword: { enabled: true },
    // Said out loud, because Better Auth turns this check off by itself while tests run.
    advanced: { disableOriginCheck: false },
    // The deadline is fixed at log in. `current` below ends an idle session sooner.
    session: { expiresIn: 24 * hour, disableSessionRefresh: true, cookieCache: { enabled: false } },
    plugins: [organization()],
  } satisfies BetterAuthOptions
  const native = betterAuth(options)

  /** Opens the workspace this person joined last, and makes one for a person who has none. */
  const openWorkspace = async (token: string, user: { readonly id: string; readonly name: string }) => {
    const { adapter, internalAdapter } = await native.$context
    const [joined] = await adapter.findMany<{ organizationId: string }>({
      model: 'member',
      where: [{ field: 'userId', value: user.id }],
      sortBy: { field: 'createdAt', direction: 'desc' },
      limit: 1,
    })
    const make = async () => {
      const createdAt = new Date()
      const { id } = await adapter.create<Record<string, unknown>, { id: string }>({
        model: 'organization',
        data: { name: `${user.name}'s workspace`, slug: crypto.randomUUID(), createdAt },
      })
      const member = { organizationId: id, userId: user.id, role: 'owner', createdAt }
      await adapter.create({ model: 'member', data: member })
      return id
    }
    const activeOrganizationId = joined?.organizationId ?? (await make())
    await internalAdapter.updateSession(token, { activeOrganizationId })
  }

  /** The person whose session these headers carry, as the database has it now. */
  const current = async (headers: Headers): Promise<Me | undefined> => {
    const found = await native.api.getSession({ headers })
    if (!found) return undefined
    const { session, user } = found
    const { adapter, internalAdapter } = await native.$context
    const idle = (Date.now() - session.updatedAt.getTime()) / 1000
    if (idle >= hour) {
      await internalAdapter.deleteSession(session.token)
      return undefined
    }
    if (idle >= minute) await internalAdapter.updateSession(session.token, { updatedAt: new Date() })

    const id = session.activeOrganizationId
    if (!id) return undefined
    const [member, workspace] = await Promise.all([
      adapter.findOne<{ role: string }>({
        model: 'member',
        where: [
          { field: 'userId', value: user.id },
          { field: 'organizationId', value: id },
        ],
      }),
      adapter.findOne<{ name: string }>({ model: 'organization', where: [{ field: 'id', value: id }] }),
    ])
    if (!member || !workspace) return undefined
    return {
      person: { id: user.id, name: user.name, email: user.email },
      workspace: { id, name: workspace.name },
      role: member.role,
      grants: Object.hasOwn(roles, member.role) ? roles[member.role as keyof R]! : [],
    }
  }

  /** Passes a call on to Better Auth, which also checks where it comes from. */
  const ask = (request: Request, route: string, body: object) => {
    const headers = new Headers(request.headers)
    headers.delete('content-length')
    const url = new URL(`${path}${route}`, request.url)
    return native.handler(new Request(url, { method: 'POST', headers, body: JSON.stringify(body) }))
  }

  const refusalOf = async (answer: Response) => {
    if (answer.status === 429) return refuse('TooManyTries')
    const { code = '' } = (await answer.json()) as { code?: string }
    const known = codes[code]
    if (known) return refuse(known)
    throw new Error(`Better Auth answered ${answer.status} ${code}`)
  }

  const enter = async (request: Request, route: string, wanted: ReadonlyArray<string>, input: object) => {
    const mistakes = mistakesIn(input, wanted)
    if (mistakes) return refuse('InvalidInput', mistakes)
    const answer = await ask(request, route, input)
    if (!answer.ok) return refusalOf(answer)
    const cookies = answer.headers.getSetCookie().map((cookie) => cookie.split(';')[0])
    const headers = new Headers({ cookie: cookies.join('; '), host: new URL(request.url).host })
    const { token, user } = (await answer.json()) as { token: string; user: { id: string; name: string } }
    await openWorkspace(token, user)
    const me = await current(headers)
    if (!me) throw new Error('A new session could not be read back')
    return reply(200, me, answer)
  }

  const operations: Readonly<Record<string, (request: Request, input: object) => Promise<Response>>> = {
    SignUp: (request, input) => enter(request, '/sign-up/email', ['name', 'email', 'password'], input),
    LogIn: (request, input) => enter(request, '/sign-in/email', ['email', 'password'], input),
    LogOut: async (request) => {
      const answer = await ask(request, '/sign-out', {})
      return answer.ok ? reply(200, { loggedOut: true }, answer) : refusalOf(answer)
    },
    WhoAmI: async (request) => {
      const me = await current(request.headers)
      return me ? reply(200, me) : refuse('NotLoggedIn')
    },
  }

  const answer = async (request: Request) => {
    const { pathname } = new URL(request.url)
    const name = pathname.startsWith(`${path}/`) ? pathname.slice(path.length + 1) : ''
    if (request.method !== 'POST' || !Object.hasOwn(operations, name)) return refuse('UnknownOperation')
    // A form on another site can post a body, but it cannot give it this type.
    const type = request.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase()
    const input: unknown = type === 'application/json' ? await request.json().catch(() => undefined) : undefined
    if (typeof input !== 'object' || input === null) return refuse('InvalidInput', 'Expected a JSON object')
    return operations[name]!(request, input)
  }

  return {
    /** Answers `POST /api/auth/LogIn` and the other three. Nothing else of Better Auth is reachable. */
    fetch: (request: Request): Promise<Response> =>
      answer(request).catch((cause: unknown) =>
        Effect.runPromise(
          Effect.as(
            Effect.logError('Auth stopped on an unexpected error', cause),
            reply(500, { message: 'Something went wrong.' }),
          ),
        ),
      ),
    /** Tells every operation who is calling. Their workspace is the scope, so they never see another one. */
    evidence: Layer.succeed(AccessEvidence, {
      resolve: (headers) =>
        Effect.promise(async () => {
          const { cookie = '', host = '' } = headers
          const me = await current(new Headers({ cookie, host }))
          return me && { actor: { id: me.person.id, scope: me.workspace.id }, grants: new Set(me.grants) }
        }),
    }),
    /**
     * Adds a person to a workspace, or changes the role they have there. It checks no
     * grant, so call it only from code you trust. They enter it at their next log in.
     */
    addMember: async ({ personId, workspaceId, role }: Membership<R>) => {
      const { adapter } = await native.$context
      const where = [
        { field: 'userId', value: personId },
        { field: 'organizationId', value: workspaceId },
      ]
      if (await adapter.update({ model: 'member', where, update: { role } })) return
      const member = { userId: personId, organizationId: workspaceId, role, createdAt: new Date() }
      await adapter.create({ model: 'member', data: member })
    },
    /** Creates the tables that are missing. For local use until migrations exist. */
    createTables: async () => (await getMigrations(options)).runMigrations(),
    /** Better Auth itself, for what is not offered here. */
    native,
  } as {
    readonly '~calls'?: Calls
    readonly fetch: (request: Request) => Promise<Response>
    readonly evidence: Layer.Layer<AccessEvidence>
    readonly addMember: (membership: Membership<R>) => Promise<void>
    readonly createTables: () => Promise<void>
    readonly native: typeof native
  }
}
