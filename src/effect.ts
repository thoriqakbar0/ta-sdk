import { betterAuth } from 'better-auth'
import { drizzle } from 'drizzle-orm/d1'
import * as Context from 'effect/Context'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import * as Schema from 'effect/Schema'
import { HttpRouter, HttpServer } from 'effect/http'

export interface WorkerBindings {
  DB: D1Database
  ORIGIN: string
  AUTH_SECRET: string
}

export class Actor extends Context.Service<
  Actor,
  {
    readonly id: string
    readonly name: string
    readonly email: string
  }
>()('ta-sdk/Actor') {}

export class Database extends Context.Service<Database, ReturnType<typeof drizzle>>()('ta-sdk/Database') {}

export interface Membership {
  readonly role: string
  readonly permissions: readonly string[]
}

export class Tenant extends Context.Service<
  Tenant,
  Membership & {
    readonly id: string
    readonly userId: string
  }
>()('ta-sdk/Tenant') {}

export class Forbidden extends Schema.TaggedError<Forbidden>()('Forbidden', {}, { httpApiStatus: 403 }) {}
export class DatabaseError extends Schema.TaggedError<DatabaseError>()(
  'DatabaseError',
  {},
  { httpApiStatus: 500 },
) {}

// Keep provider details out of errors encoded by HttpApi.
export const query = <A>(run: (db: Database['Service']) => PromiseLike<A>) =>
  Database.use((db) =>
    Effect.tryPromise({
      try: () => run(db),
      catch: () => new DatabaseError(),
    }),
  )

export const authorize = Effect.fn('ta.authorize')(function* (permission: string) {
  const tenant = yield* Tenant
  if (!tenant.permissions.includes(permission)) return yield* new Forbidden()
  return tenant
})

// Membership is always resolved on the server for the authenticated actor.
// The requested ID only selects a workspace. It cannot grant a role.
export function tenantScope<E, R>(
  lookup: (workspaceId: string, userId: string) => Effect.Effect<Membership | null | undefined, E, R>,
) {
  return Effect.fn('ta.tenantScope')(function* <A, Err, Req>(
    workspaceId: string,
    operation: Effect.Effect<A, Err, Req>,
  ) {
    const { id: userId } = yield* Actor
    const membership = yield* lookup(workspaceId, userId)
    if (!membership) return yield* new Forbidden()
    return yield* Effect.provideService(operation, Tenant, { ...membership, id: workspaceId, userId })
  })
}

type Routes<Extra> = Layer.Layer<
  never,
  never,
  | HttpRouter.HttpRouter
  | Layer.Success<typeof HttpServer.layerServices>
  | HttpRouter.Request<'Requires', Actor | Database | Extra>
>

export function withBindings<Env extends WorkerBindings, Extra>(
  bindings: (env: Env) => Context.Context<Extra>,
) {
  return (options: { page: (signedIn: boolean) => string; routes: Routes<Extra> }) => {
    const api = HttpRouter.toWebHandler(options.routes.pipe(Layer.provide(HttpServer.layerServices)), {
      disableLogger: true,
    })
    return {
      async fetch(request: Request, env: Env): Promise<Response> {
        const origin = env.ORIGIN || new URL(request.url).origin
        const auth = betterAuth({
          database: env.DB,
          baseURL: origin,
          secret: env.AUTH_SECRET,
          emailAndPassword: { enabled: true },
          telemetry: { enabled: false },
        })
        const path = new URL(request.url).pathname
        if (path.startsWith('/api/auth/')) return auth.handler(request)
        const session = await auth.api.getSession({ headers: request.headers })
        if (path === '/' && request.method === 'GET') {
          return new Response(options.page(Boolean(session)), {
            headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' },
          })
        }
        if (!session) return new Response(null, { status: 401 })
        if (
          request.method !== 'GET' &&
          request.headers.has('Origin') &&
          request.headers.get('Origin') !== origin
        )
          return new Response(null, { status: 403 })

        const { id, name, email } = session.user
        const services = bindings(env).pipe(
          Context.add(Actor, { id, name, email }),
          Context.add(Database, drizzle(env.DB)),
        )
        return api.handler(request, services)
      },
      dispose: api.dispose,
    }
  }
}

export const createApp = withBindings((_env: WorkerBindings) => Context.empty())
