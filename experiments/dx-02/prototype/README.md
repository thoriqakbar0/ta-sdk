# Experimental ta-sdk with Effect

Use `./ta-sdk/index` in worker.ts. The Worker handles sessions, Better Auth, Drizzle D1 and per-request Effect services. Leave the supplied auth migration intact and add application migrations. Put `import { appStack } from "./ta-sdk/stack"; export default appStack("my-app")` in alchemy.run.ts.

GET / serves your `page(signedIn)` HTML. Built-in Better Auth endpoints accept POST JSON at /api/auth/sign-up/email with name, email, password, /api/auth/sign-in/email with email, password, and /api/auth/sign-out with {}. GET /api/auth/get-session returns the current session. Other routes require sign-in. Define them with Effect HttpApi and provide their group handlers through a Layer.

```ts
import { Effect, Layer, Schema } from "effect"
import { HttpApi, HttpApiGroup, HttpApiEndpoint, HttpApiBuilder } from "effect/http-api"
import { createApp, Actor, query, DatabaseError } from "./ta-sdk/index"
import { sql } from "drizzle-orm"

const group = HttpApiGroup.make("app").add(
  HttpApiEndpoint.post("echo", "/api/echo", {
    payload: Schema.Struct({ text: Schema.String }),
    success: Schema.Struct({ author: Schema.String, text: Schema.String }),
    error: DatabaseError
  })
)
const api = HttpApi.make("app").add(group)
const handlers = HttpApiBuilder.group(api, "app", h => h
  .handle("echo", ({payload}) => Effect.gen(function* () {
    const me = yield* Actor
    yield* query(db => db.run(sql`SELECT 1`))
    return { author: me.email, text: payload.text }
  }))
)
export default createApp({
  page: signedIn => signedIn ? "<p>Ready</p>" : "<p>Welcome</p>",
  routes: HttpApiBuilder.layer(api).pipe(Layer.provide(handlers))
})
```

- `yield* Actor` returns id, name and email. `yield* Billing` returns ORIGIN, BILLING_URL and BILLING_KEY for server use. Import these services from the adapter. Wrap Promise calls in `Effect.tryPromise` and handle errors.
- `yield* query(db => ...)` runs a Drizzle promise and maps failures to DatabaseError. `yield* Database` returns Drizzle directly. Endpoints declare allowed errors, e.g. `error: [Forbidden, DatabaseError]`. Use Schema.TaggedError with httpApiStatus for your own errors.
- Optional `const scoped = tenantScope((workspaceId, userId) => ...)` takes an Effect returning server-verified `{ role, permissions: string[] }` or null. `scoped(id, operation)` provides Tenant or fails with Forbidden. Within the operation, `yield* authorize("some-permission")` returns the permitted tenant or fails with Forbidden. Include tenant IDs in all workspace queries yourself.
