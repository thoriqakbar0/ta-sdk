import { betterAuth } from 'better-auth'
import type { App } from '../catalog'
import { service } from './services'
import { organizationOptions } from './organizations/auth'
import * as organizations from './organizations/app'
import * as billing from './billing/app'
import * as ai from './ai/app'
import * as jobs from './jobs/app'
import * as crm from './crm/app'
import * as booking from './booking/app'

const login = `
<form>
  <label>Email <input name="email" type="email" required></label>
  <label>Password <input name="password" type="password" required></label>
  <button value="sign-up">Register</button>
  <button value="sign-in">Sign in</button>
</form>
<p role="alert"></p>
<script>
document.querySelector('form').onsubmit = async event => {
  event.preventDefault()
  const fields = Object.fromEntries(new FormData(event.target))
  const response = await fetch('/api/auth/' + event.submitter.value + '/email', {
    method: 'POST', headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({...fields, name: 'Customer'})
  })
  if (response.ok) location.reload()
  else document.querySelector('[role=alert]').textContent = 'Authentication failed'
}
</script>`

const logout = `<button onclick="fetch('/api/auth/sign-out', {method:'POST',headers:{'Content-Type':'application/json'},body:'{}'}).then(()=>location.reload())">Sign out</button>`

type Env = {
  APP: App
  DB: D1Database
  AUTH_SECRET: string
  ORIGIN: string
  SERVICE_URL: string
  SERVICE_TOKEN: string
  PRO_PRICE_ID: string
  WEBHOOK_SECRET: string
  JOBS: Queue<jobs.JobMessage>
}

const screens = { crm, booking, organizations, billing, ai, jobs }

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext) {
    const url = new URL(request.url)
    const origin = env.ORIGIN || url.origin
    const post = service(env)
    if (env.APP === 'billing' && url.pathname === '/api/billing/webhook') {
      if (request.method !== 'POST') return new Response(null, { status: 405 })
      return billing.webhook(request, env.DB, env.WEBHOOK_SECRET)
    }
    const auth = betterAuth({
      database: env.DB,
      secret: env.AUTH_SECRET,
      baseURL: origin,
      emailAndPassword: { enabled: true },
      telemetry: { enabled: false },
      ...(env.APP === 'organizations' ? organizationOptions(env.DB, origin, post) : {}),
    })
    if (url.pathname.startsWith('/api/auth/')) return auth.handler(request)
    const session = await auth.api.getSession({ headers: request.headers })
    if (url.pathname === '/') {
      return new Response(
        '<!doctype html><title>Benchmark</title>' + (session ? logout + screens[env.APP].html : login),
        {
          headers: {
            'content-type': 'text/html; charset=utf-8',
            'cache-control': 'no-store',
            'referrer-policy': 'no-referrer',
          },
        },
      )
    }
    if (!session) return new Response(null, { status: 401 })
    if (
      request.method !== 'GET' &&
      request.headers.has('origin') &&
      request.headers.get('origin') !== origin
    ) {
      return new Response(null, { status: 403 })
    }
    const userId = session.user.id
    switch (env.APP) {
      case 'crm':
        return crm.handle(request, env.DB, userId)
      case 'booking':
        return booking.handle(request, env.DB, userId)
      case 'billing':
        return billing.handle(request, env.DB, userId, post, env.PRO_PRICE_ID)
      case 'ai':
        return ai.handle(request, env.DB, userId, post, ctx)
      case 'jobs':
        return jobs.handle(request, env.DB, userId, env.JOBS)
      default:
        return new Response(null, { status: 404 })
    }
  },
  async queue(batch: MessageBatch<jobs.JobMessage>, env: Env) {
    await jobs.consume(batch, env.DB, service(env))
  },
}
