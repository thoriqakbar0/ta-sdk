/** Experimental ta-sdk, frozen for the DX trial. No product-specific operations. */
import { betterAuth } from "better-auth"
import { drizzle } from "drizzle-orm/d1"

export type Bindings = {
  DB: D1Database
  ORIGIN: string
  AUTH_SECRET: string
  BILLING_URL: string
  BILLING_KEY: string
}

export function createApp(options: {
  page: (signedIn: boolean) => string
  handle: (input: {
    request: Request
    user: { id: string; email: string; name: string }
    db: ReturnType<typeof drizzle>
    env: Bindings
  }) => Promise<Response>
}) {
  return {
    async fetch(request: Request, env: Bindings) {
      const auth = betterAuth({
        database: env.DB, baseURL: env.ORIGIN, secret: env.AUTH_SECRET,
        emailAndPassword: { enabled: true }, telemetry: { enabled: false },
      })
      const path = new URL(request.url).pathname
      if (path.startsWith("/api/auth/")) return auth.handler(request)
      const session = await auth.api.getSession({headers:request.headers})
      if (path === "/" && request.method === "GET")
        return new Response(options.page(Boolean(session)), {
          headers: {"content-type":"text/html; charset=utf-8", "cache-control":"no-store"},
        })
      if (!session) return new Response(null, {status:401})
      if (request.method !== "GET" && request.headers.has("Origin") && request.headers.get("Origin") !== env.ORIGIN)
        return new Response(null, {status:403})
      return options.handle({ request, user:session.user, db:drizzle(env.DB), env })
    },
  }
}
