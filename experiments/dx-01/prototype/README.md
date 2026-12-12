# Experimental ta-sdk 0.0.1

The prototype wires Better Auth, D1, Drizzle and an Alchemy stack. It includes Better Auth's default SQLite migration in migrations/0000_auth.sql. Leave that file intact.

- In worker.ts use `import { createApp } from "./ta-sdk/index"` and `export default createApp({page, handle})`.
- `page(signedIn: boolean): string` returns HTML at GET /. You own the full UI.
- All other requests except Better Auth routes reach `async handle({request,user,db,env})` after sign-in. Return a Response. Anonymous requests get 401. user has id, name, email. db is a Drizzle D1 client. env.DB is the raw D1 binding.
- Built-in Better Auth endpoints accept POST JSON to /api/auth/sign-up/email with name, email, password, /api/auth/sign-in/email with email, password, or /api/auth/sign-out with {}. GET /api/auth/get-session returns the session.
- Add your SQL migrations to migrations/. Use `export { default } from ...` only if appropriate. For alchemy.run.ts use `import {appStack} from "./ta-sdk/stack"; export default appStack("my-app")`. Use native resources as needed.
