import { auth, type AuthOptions } from '@ta-sdk/auth'
import { expose, models } from '@ta-sdk/db'
import { D1 } from '@ta-sdk/db/d1'
import { api } from '@ta-sdk/rpc/http'
import { Layer } from 'effect'

interface Env {
  DB: Parameters<typeof D1.layer>[0] & AuthOptions['database']
  APP_ORIGIN: string
  BETTER_AUTH_SECRET: string
}

export function application(name: string, definitions: Parameters<typeof models>[1]) {
  const operations = definitions.map(model => expose(model, ['create', 'list']))
  const routes = api(name, operations, { path: '/api' })
  const roles = { owner: routes.outline.map(op => op.name), editor: [], viewer: [] }
  const app = models(name, definitions)

  const worker = {
    async fetch(request: Request, env: Env): Promise<Response> {
      const url = new URL(request.url)
      if (url.origin !== env.APP_ORIGIN) return new Response(null, { status: 404 })
      const account = auth({
        database: env.DB,
        address: env.APP_ORIGIN,
        secret: env.BETTER_AUTH_SECRET,
        roles,
      })
      if (url.pathname.startsWith('/api/auth/')) return account.fetch(request)
      if (url.pathname === '/') return Response.json({ app: name, api: '/api' })
      const handler = routes.serve(app.pipe(
        Layer.provide(account.evidence),
        Layer.provide(D1.layer(env.DB)),
      ))
      try {
        return await handler.fetch(request)
      } finally {
        await handler.dispose()
      }
    },
  }
  return { worker, roles }
}
