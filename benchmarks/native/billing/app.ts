import type { Post } from '../services'

const json = (value: unknown, status = 200) =>
  Response.json(value, {
    status,
    headers: { 'Cache-Control': 'no-store' },
  })

export const html: string = `<section>
<h1>Subscription</h1><p id="billing-plan" role="status">Loading subscription…</p>
<button id="billing-upgrade" hidden>Upgrade</button>
<button id="billing-report" hidden>Download report</button>
<p id="billing-error" role="alert"></p>
</section><script>
(() => {
  const plan = document.getElementById('billing-plan');
  const upgrade = document.getElementById('billing-upgrade');
  const report = document.getElementById('billing-report');
  const error = document.getElementById('billing-error');
  async function refresh() {
    try {
      const res = await fetch('/api/subscription', { cache: 'no-store' });
      if (!res.ok) throw new Error('Unable to load subscription');
      const data = await res.json();
      plan.textContent = data.plan === 'pro' ? 'Pro' : 'Free';
      upgrade.hidden = data.plan !== 'free';
      report.hidden = data.plan !== 'pro';
      error.textContent = '';
    } catch (e) { error.textContent = e.message; }
  }
  report.addEventListener('click', () => location.assign('/api/report'));
  upgrade.addEventListener('click', async () => {
    upgrade.disabled = true;
    try {
      const res = await fetch('/api/checkout', { method: 'POST' });
      if (!res.ok) throw new Error('Unable to start checkout');
      const data = await res.json();
      location.assign(data.url);
    } catch (e) { error.textContent = e.message; upgrade.disabled = false; }
  });
  window.addEventListener('pageshow', refresh);
  window.addEventListener('focus', refresh);
  refresh();
})();
</script>`

async function isPro(db: D1Database, accountId: string): Promise<boolean> {
  const row = await db
    .prepare('SELECT status FROM billing_subscriptions WHERE account_id = ?')
    .bind(accountId)
    .first<{ status: string }>()
  return row?.status === 'active'
}

export async function handle(
  request: Request,
  db: D1Database,
  userId: string,
  post: Post,
  priceId: string,
): Promise<Response> {
  if (!userId) return json({ error: 'Unauthorized' }, 401)
  const path = new URL(request.url).pathname
  if (path === '/api/subscription' && request.method === 'GET') {
    return json({ plan: (await isPro(db, userId)) ? 'pro' : 'free' })
  }
  if (path === '/api/report' && request.method === 'GET') {
    if (!(await isPro(db, userId))) return json({ error: 'Pro required' }, 403)
    return new Response('metric,value\nplan,pro\n', {
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': 'attachment; filename="report.csv"',
        'Cache-Control': 'no-store',
      },
    })
  }
  if (path === '/api/checkout' && request.method === 'POST') {
    const response = await post('/checkouts', { accountId: userId, priceId }).catch(() => null)
    if (!response?.ok) return json({ error: 'Checkout service failed' }, 502)
    const data: unknown = await response.json().catch(() => null)
    if (
      !data ||
      typeof data !== 'object' ||
      !('id' in data) ||
      !('url' in data) ||
      typeof data.id !== 'string' ||
      !data.id.trim() ||
      typeof data.url !== 'string'
    ) {
      return json({ error: 'Invalid checkout response' }, 502)
    }
    let url: URL
    try {
      url = new URL(data.url)
    } catch {
      return json({ error: 'Invalid checkout URL' }, 502)
    }
    if (url.protocol !== 'https:') return json({ error: 'Invalid checkout URL' }, 502)
    await db
      .prepare('INSERT INTO billing_checkouts (id, account_id) VALUES (?, ?)')
      .bind(data.id, userId)
      .run()
    return json({ url: data.url })
  }
  return json({ error: 'Not found' }, 404)
}

export async function webhook(request: Request, db: D1Database, secret: string): Promise<Response> {
  const signature = request.headers.get('x-billing-signature') ?? ''
  if (!/^[0-9a-f]{64}$/.test(signature)) return json({ error: 'Invalid signature' }, 401)
  const bytes = await request.arrayBuffer()
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['verify'],
  )
  const supplied = Uint8Array.from(signature.match(/../g)!, (hex) => parseInt(hex, 16))
  if (!(await crypto.subtle.verify('HMAC', key, supplied, bytes)))
    return json({ error: 'Invalid signature' }, 401)
  let event: unknown
  try {
    event = JSON.parse(new TextDecoder('utf-8', { fatal: true, ignoreBOM: false }).decode(bytes))
  } catch {
    return json({ error: 'Malformed event' }, 400)
  }
  if (!event || typeof event !== 'object') return json({ error: 'Malformed event' }, 400)
  const { id, checkoutId, version, status } = event as Record<string, unknown>
  if (
    typeof id !== 'string' ||
    !id.trim() ||
    typeof checkoutId !== 'string' ||
    !checkoutId.trim() ||
    typeof version !== 'number' ||
    !Number.isSafeInteger(version) ||
    version <= 0 ||
    (status !== 'active' && status !== 'canceled')
  )
    return json({ error: 'Malformed event' }, 400)
  const checkout = await db
    .prepare('SELECT account_id FROM billing_checkouts WHERE id = ?')
    .bind(checkoutId)
    .first<{ account_id: string }>()
  if (!checkout) return json({ error: 'Unknown checkout' }, 404)
  // A replay reads only the immutable original event, never the replay's payload.
  await db.batch([
    db
      .prepare(
        'INSERT INTO billing_events (id, account_id, version, status) VALUES (?, ?, ?, ?) ON CONFLICT(id) DO NOTHING',
      )
      .bind(id, checkout.account_id, version, status),
    db
      .prepare(
        `INSERT INTO billing_subscriptions (account_id, version, status)
      SELECT account_id, version, status FROM billing_events WHERE id = ?
      ON CONFLICT(account_id) DO UPDATE SET version = excluded.version, status = excluded.status
      WHERE excluded.version > billing_subscriptions.version`,
      )
      .bind(id),
  ])
  return json({ ok: true })
}
