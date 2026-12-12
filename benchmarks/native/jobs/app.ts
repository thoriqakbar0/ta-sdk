import type { Post } from '../services'

export type JobMessage = { id: string; generation: number }
type Job = JobMessage & { user_id: string; title: string; status: string; attempts: number }
const json = (body: unknown, status = 200) => Response.json(body, { status })

async function enqueue(db: D1Database, queue: Queue<JobMessage>, job: JobMessage): Promise<boolean> {
  try {
    await queue.send(job)
    return true
  } catch {
    await db
      .prepare(
        "UPDATE report_jobs SET status = 'failed' WHERE id = ? AND generation = ? AND status = 'queued'",
      )
      .bind(job.id, job.generation)
      .run()
    return false
  }
}

export async function handle(
  request: Request,
  db: D1Database,
  userId: string,
  queue: Queue<JobMessage>,
): Promise<Response> {
  if (!userId) return json({ error: 'Sign in required' }, 401)
  const path = new URL(request.url).pathname
  if (path === '/api/jobs' && request.method === 'GET') {
    const rows = await db
      .prepare('SELECT id, title, status, attempts FROM report_jobs WHERE user_id = ? ORDER BY rowid DESC')
      .bind(userId)
      .all()
    return json(rows.results)
  }
  if (path === '/api/jobs' && request.method === 'POST') {
    let body: { requestId?: unknown; title?: unknown }
    try {
      body = (await request.json()) as typeof body
    } catch {
      return json({ error: 'Invalid JSON' }, 400)
    }
    if (
      !body ||
      typeof body.requestId !== 'string' ||
      !body.requestId.trim() ||
      typeof body.title !== 'string' ||
      !body.title.trim()
    ) {
      return json({ error: 'Request ID and title are required' }, 400)
    }
    const id = crypto.randomUUID()
    const inserted = await db
      .prepare(
        "INSERT INTO report_jobs (id, user_id, request_id, title, status) VALUES (?, ?, ?, ?, 'queued') ON CONFLICT(user_id, request_id) DO NOTHING RETURNING id",
      )
      .bind(id, userId, body.requestId, body.title)
      .first<{ id: string }>()
    if (!inserted) {
      const existing = await db
        .prepare('SELECT id, title FROM report_jobs WHERE user_id = ? AND request_id = ?')
        .bind(userId, body.requestId)
        .first<{ id: string; title: string }>()
      if (!existing || existing.title !== body.title)
        return json({ error: 'Request ID already used with another title' }, 409)
      return json({ id: existing.id }, 202)
    }
    if (!(await enqueue(db, queue, { id, generation: 1 })))
      return json({ error: 'Could not queue report', id }, 503)
    return json({ id }, 202)
  }
  const retry = path.match(/^\/api\/jobs\/([^/]+)\/retry$/)
  if (retry && request.method === 'POST') {
    const job = await db
      .prepare('SELECT * FROM report_jobs WHERE id = ? AND user_id = ?')
      .bind(retry[1], userId)
      .first<Job>()
    if (!job) return json({ error: 'Report not found' }, 404)
    if (job.status !== 'failed') return json({ error: 'Report is not failed' }, 409)
    const next = await db
      .prepare(
        "UPDATE report_jobs SET status = 'queued', attempts = 0, generation = generation + 1 WHERE id = ? AND user_id = ? AND status = 'failed' AND generation = ? RETURNING id, generation",
      )
      .bind(job.id, userId, job.generation)
      .first<JobMessage>()
    if (!next) return json({ error: 'Report already retried' }, 409)
    if (!(await enqueue(db, queue, next))) return json({ error: 'Could not queue report', id: job.id }, 503)
    return json({ id: job.id }, 202)
  }
  return json({ error: 'Not found' }, 404)
}

export async function consume(batch: MessageBatch<JobMessage>, db: D1Database, post: Post): Promise<void> {
  for (const message of batch.messages) {
    const { id, generation } = message.body
    const job = await db
      .prepare(
        "UPDATE report_jobs SET attempts = attempts + 1 WHERE id = ? AND generation = ? AND status = 'queued' AND attempts < 3 RETURNING *",
      )
      .bind(id, generation)
      .first<Job>()
    if (!job) {
      message.ack()
      continue
    }
    let success = false
    try {
      success = (await post('/deliver', { id, title: job.title }, id)).ok
    } catch {
      /* The queue retries lost acknowledgements as well as provider failures. */
    }
    if (success || job.attempts >= 3) {
      await db
        .prepare("UPDATE report_jobs SET status = ? WHERE id = ? AND generation = ? AND status = 'queued'")
        .bind(success ? 'completed' : 'failed', id, generation)
        .run()
      message.ack()
    } else {
      message.retry({ delaySeconds: 0 })
    }
  }
}

export const html: string = `
<section aria-labelledby="reports-heading">
  <h1 id="reports-heading">Reports</h1>
  <form id="report-form">
    <label for="report-title">Report title</label>
    <input id="report-title" name="title" required>
    <button type="submit">Queue report</button>
  </form>
  <p id="report-error" role="alert"></p>
  <ul id="reports" aria-live="polite"></ul>
</section>
<script>
(() => {
  const form = document.getElementById('report-form');
  const input = document.getElementById('report-title');
  const error = document.getElementById('report-error');
  const list = document.getElementById('reports');
  let pending = null;
  let timer;
  async function refresh() {
    clearTimeout(timer);
    try {
      const response = await fetch('/api/jobs');
      if (!response.ok) throw new Error('Could not load reports');
      const jobs = await response.json();
      list.replaceChildren();
      for (const job of jobs) {
        const row = document.createElement('li');
        const status = job.status.charAt(0).toUpperCase() + job.status.slice(1);
        row.textContent = job.title + ' — ' + status + ' — Attempts: ' + job.attempts + ' ';
        if (job.status === 'failed') {
          const button = document.createElement('button');
          button.textContent = 'Retry';
          button.onclick = async () => {
            button.disabled = true;
            try {
              const result = await fetch('/api/jobs/' + encodeURIComponent(job.id) + '/retry', {method: 'POST'});
              if (!result.ok) throw new Error('Could not retry report');
              error.textContent = '';
            } catch (e) { error.textContent = e.message; }
            await refresh();
          };
          row.append(button);
        }
        list.append(row);
      }
      if (jobs.some(job => job.status === 'queued')) timer = setTimeout(refresh, 500);
    } catch (e) {
      error.textContent = e.message;
      timer = setTimeout(refresh, 1500);
    }
  }
  form.onsubmit = async event => {
    event.preventDefault();
    const title = input.value;
    if (!title.trim()) return;
    if (!pending || pending.title !== title) pending = { requestId: crypto.randomUUID(), title };
    const button = form.querySelector('button');
    button.disabled = true;
    try {
      const result = await fetch('/api/jobs', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(pending)});
      if (!result.ok) throw new Error('Could not queue report');
      pending = null;
      input.value = '';
      error.textContent = '';
    } catch (e) { error.textContent = e.message; }
    button.disabled = false;
    await refresh();
  };
  refresh();
})();
</script>`
