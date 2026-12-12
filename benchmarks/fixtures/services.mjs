import { randomBytes, randomUUID, createHmac } from 'node:crypto'
import { Response } from 'miniflare'

const secret = () => randomBytes(32).toString('hex')
const checkoutOrigin = 'https://checkout.example.test'

// Runs outside the Worker. Fault controls and received messages have no app routes.
export function providers(app) {
  const token = secret()
  const webhookSecret = secret()
  const serviceOrigin = 'https://private.example.test'
  const price = 'pro-' + randomUUID()
  const inbox = []
  const checkouts = []
  const drafts = []
  const deliveries = []
  const accepted = new Map()

  const services = {
    price,
    inbox,
    checkouts,
    drafts,
    deliveries,
    accepted,
    generate: ({ prompt }) => new Response('Draft: ' + prompt),
    deliver: () => 'accept',
    mailAvailable: true,
    checkoutAvailable: true,

    async outbound(request) {
      const url = new URL(request.url)
      if (
        url.origin !== serviceOrigin ||
        request.method !== 'POST' ||
        request.headers.get('authorization') !== 'Bearer ' + token
      ) {
        return new Response(null, { status: 403 })
      }
      const key = request.headers.get('idempotency-key')
      const data = await request.json()
      switch (app + url.pathname) {
        case 'organizations/invitations':
          if (!services.mailAvailable) return new Response(null, { status: 503 })
          inbox.push(data)
          return new Response(null, { status: 202 })
        case 'billing/checkouts': {
          if (!services.checkoutAvailable) return new Response(null, { status: 503 })
          const id = randomUUID()
          const url = checkoutOrigin + '/' + id
          checkouts.push({ ...data, id, url })
          return Response.json({ id, url })
        }
        case 'ai/generate':
          drafts.push({ ...data, key })
          return services.generate(data)
        case 'jobs/deliver': {
          const attempt = { ...data, key }
          deliveries.push(attempt)
          if (!key || key !== data.id) return new Response(null, { status: 400 })
          const outcome = await services.deliver(attempt)
          if (outcome !== 'reject' && !accepted.has(key)) accepted.set(key, data)
          // "lost" accepts the effect but responds as if the acknowledgement was lost.
          return new Response(null, { status: outcome === 'accept' ? 202 : 503 })
        }
        default:
          return new Response(null, { status: 404 })
      }
    },

    async sendEvent(baseURL, event, { alter = false } = {}) {
      const data = typeof event === 'string' ? event : JSON.stringify(event, null, 2)
      const signature = createHmac('sha256', webhookSecret).update(data).digest('hex')
      const response = await fetch(baseURL + '/api/billing/webhook', {
        method: 'POST',
        body: alter ? data + ' ' : data,
        headers: { 'content-type': 'application/json', 'x-billing-signature': signature },
      })
      await response.arrayBuffer()
      return response.status
    },

    // Route only the hosted page. Its webhook still enters the Worker over HTTP.
    async hostCheckout(page, baseURL) {
      await page.route(checkoutOrigin + '/**', async (route) => {
        const checkout = checkouts.find((c) => c.url === route.request().url())
        if (!checkout) return route.fulfill({ status: 404 })
        if (route.request().method() === 'GET') {
          return route.fulfill({
            contentType: 'text/html',
            body: '<form method="post"><button>Confirm subscription</button></form>',
          })
        }
        const status = await services.sendEvent(baseURL, {
          id: randomUUID(),
          checkoutId: checkout.id,
          version: 1,
          status: 'active',
        })
        if (status < 200 || status >= 300) return route.fulfill({ status: 502 })
        await route.fulfill({ status: 303, headers: { location: baseURL + '/?checkout=success' } })
      })
    },
  }
  // The default fetch bridge turns stream errors into a clean EOF. Use the
  // Node transport for generation so tests can cut the actual connection.
  if (app === 'ai') {
    const handle = services.outbound
    services.outbound = {
      async node(req, res) {
        try {
          const response = await handle(
            new Request('https://' + req.headers.host + req.url, {
              method: req.method,
              headers: req.headers,
              body: req,
              duplex: 'half',
            }),
          )
          res.writeHead(response.status, Object.fromEntries(response.headers))
          if (response.body) for await (const chunk of response.body) res.write(chunk)
          res.end()
        } catch {
          res.destroy()
        }
      },
    }
  }
  return {
    services,
    bindings: {
      SERVICE_URL: serviceOrigin,
      SERVICE_TOKEN: token,
      ...(app === 'billing' ? { PRO_PRICE_ID: price, WEBHOOK_SECRET: webhookSecret } : {}),
    },
  }
}
