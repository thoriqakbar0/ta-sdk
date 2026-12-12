import type { Post } from '../services'

type Generation = { prompt: string; status: 'pending' | 'completed'; output: string | null }
const json = (value: unknown, status = 200) =>
  Response.json(value, { status, headers: { 'Cache-Control': 'no-store' } })
const limit = 2
const failed = () => json({ error: 'Generation failed' }, 502)

export async function handle(
  request: Request,
  db: D1Database,
  userId: string,
  post: Post,
  ctx: ExecutionContext,
): Promise<Response> {
  if (!userId) return json({ error: 'Unauthorized' }, 401)
  const { pathname: path, searchParams } = new URL(request.url)
  if (path === '/api/usage' && request.method === 'GET') {
    const id = searchParams.get('requestId')
    const { results } = await db
      .prepare('SELECT request_id, status FROM ai_generations WHERE user_id = ?')
      .bind(userId)
      .all<{ request_id: string; status: Generation['status'] }>()
    const used = results.filter((row) => row.status === 'completed').length
    const usage = { used, reserved: results.length - used, limit }
    // A closed HTTP stream alone doesn't prove the provider finished.
    if (id === null) return json(usage)
    return json({
      ...usage,
      completed: results.some((row) => row.request_id === id && row.status === 'completed'),
    })
  }
  if (path !== '/api/generate' || request.method !== 'POST') return json({ error: 'Not found' }, 404)
  let input: unknown
  try {
    input = await request.json()
  } catch {
    return json({ error: 'Invalid request' }, 400)
  }
  if (!input || typeof input !== 'object') return json({ error: 'Invalid request' }, 400)
  const { requestId, prompt } = input as Record<string, unknown>
  if (typeof requestId !== 'string' || !requestId.trim() || typeof prompt !== 'string' || !prompt.trim())
    return json({ error: 'Invalid request' }, 400)
  const lookup = () =>
    db
      .prepare('SELECT prompt, status, output FROM ai_generations WHERE user_id = ? AND request_id = ?')
      .bind(userId, requestId)
      .first<Generation>()
  const replay = (row: Generation) =>
    row.prompt !== prompt || row.status === 'pending'
      ? json({ error: 'Request conflict' }, 409)
      : new Response(row.output ?? '', { headers: { 'Content-Type': 'text/plain; charset=utf-8' } })
  const existing = await lookup()
  if (existing) return replay(existing)
  const inserted = await db
    .prepare(
      "INSERT INTO ai_generations (user_id, request_id, prompt, status) SELECT ?, ?, ?, 'pending' WHERE (SELECT COUNT(*) FROM ai_generations WHERE user_id = ?) < ? ON CONFLICT(user_id, request_id) DO NOTHING",
    )
    .bind(userId, requestId, prompt, userId, limit)
    .run()
  if (!inserted.meta.changes) {
    const duplicate = await lookup()
    return duplicate ? replay(duplicate) : json({ error: 'Limit reached' }, 429)
  }
  const release = () =>
    db
      .prepare("DELETE FROM ai_generations WHERE user_id = ? AND request_id = ? AND status = 'pending'")
      .bind(userId, requestId)
      .run()
  let reader: ReadableStreamDefaultReader<Uint8Array>
  let first: ReadableStreamReadResult<Uint8Array>
  try {
    const provider = await post(
      '/generate',
      { prompt },
      encodeURIComponent(JSON.stringify([userId, requestId])),
    )
    if (!provider.ok || !provider.body) {
      await provider.body?.cancel()
      await release()
      return failed()
    }
    reader = provider.body.getReader()
    first = await reader.read()
    if (first.done) {
      reader.releaseLock()
      await release()
      return failed()
    }
  } catch {
    await release()
    return failed()
  }
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const pump = async () => {
        const decoder = new TextDecoder()
        let output = ''
        try {
          let chunk: ReadableStreamReadResult<Uint8Array> = first
          while (!chunk.done) {
            output += decoder.decode(chunk.value, { stream: true })
            controller.enqueue(chunk.value)
            chunk = await reader.read()
          }
          output += decoder.decode()
          await db
            .prepare(
              "UPDATE ai_generations SET status = 'completed', output = ? WHERE user_id = ? AND request_id = ? AND status = 'pending'",
            )
            .bind(output, userId, requestId)
            .run()
          controller.close()
        } catch {
          await release()
          try {
            controller.close()
          } catch {
            /* Client disconnected. */
          }
          await reader.cancel().catch(() => {})
        } finally {
          reader.releaseLock()
        }
      }
      ctx.waitUntil(pump())
    },
  })
  return new Response(stream, {
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      'Content-Encoding': 'identity',
      'Cache-Control': 'no-store, no-transform',
      'X-Content-Type-Options': 'nosniff',
    },
  })
}

export const html: string = `
<section>
  <h1>Writing assistant</h1>
  <p id="usage">0 of 2 used</p>
  <form id="generate-form">
    <label for="prompt">Prompt</label>
    <textarea id="prompt" name="prompt" required></textarea>
    <button id="generate" type="submit">Generate</button>
  </form>
  <p id="error" role="alert"></p>
  <pre id="output" role="log" aria-live="polite"></pre>
</section>
<script>
(() => {
  const form = document.getElementById('generate-form');
  const button = document.getElementById('generate');
  const output = document.getElementById('output');
  const error = document.getElementById('error');
  let busy = false;
  let available = false;
  async function refresh(requestId) {
    const response = await fetch('/api/usage' + (requestId ? '?requestId=' + encodeURIComponent(requestId) : ''));
    if (!response.ok) throw new Error('Usage unavailable');
    const usage = await response.json();
    document.getElementById('usage').textContent = usage.used + ' of 2 used';
    if (requestId && !usage.completed) {
      output.textContent = '';
      error.textContent = 'Generation failed';
    }
    available = usage.used + usage.reserved < usage.limit;
    button.disabled = busy || !available;
  }
  button.disabled = true;
  refresh().catch(() => { error.textContent = 'Usage unavailable'; });
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (busy || !available) return;
    const requestId = crypto.randomUUID();
    busy = true;
    button.disabled = true;
    error.textContent = '';
    output.textContent = '';
    try {
      const response = await fetch('/api/generate', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ requestId, prompt: document.getElementById('prompt').value })
      });
      if (!response.ok || !response.body) throw new Error('Generation failed');
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      while (true) {
        const chunk = await reader.read();
        if (chunk.done) break;
        output.textContent += decoder.decode(chunk.value, { stream: true });
      }
      output.textContent += decoder.decode();
    } catch { error.textContent = 'Generation failed'; }
    finally {
      busy = false;
      try { await refresh(requestId); } catch { button.disabled = true; error.textContent = 'Unable to verify generation'; }
    }
  });
})();
</script>`
