import { and, eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/d1';
import { contacts } from './schema';

export async function handle(request: Request, database: D1Database, userId: string): Promise<Response> {
  if (!userId) return Response.json({ error: 'Unauthorized' }, { status: 401 });
  const db = drizzle(database);
  const path = new URL(request.url).pathname;
  if (path === '/api/contacts' && request.method === 'GET') {
    return Response.json(await db.select({ id: contacts.id, name: contacts.name, email: contacts.email, stage: contacts.stage }).from(contacts).where(eq(contacts.ownerId, userId)));
  }
  if (path === '/api/contacts' && request.method === 'POST') {
    let body: Record<string, unknown>;
    try { body = await request.json(); } catch { return Response.json({ error: 'Invalid JSON' }, { status: 400 }); }
    if (!body || typeof body.name !== 'string' || !body.name.trim() || typeof body.email !== 'string' || !body.email.trim()) {
      return Response.json({ error: 'Name and Email are required' }, { status: 400 });
    }
    const contact = { id: crypto.randomUUID(), ownerId: userId, name: body.name.trim(), email: body.email.trim().toLowerCase(), stage: 'Lead' as const };
    const inserted = await db.insert(contacts).values(contact).onConflictDoNothing().returning({ id: contacts.id, name: contacts.name, email: contacts.email, stage: contacts.stage });
    if (!inserted.length) return Response.json({ error: 'Duplicate contact' }, { status: 409 });
    return Response.json(inserted[0], { status: 201 });
  }
  const match = path.match(/^\/api\/contacts\/([^/]+)$/);
  if (match && request.method === 'PATCH') {
    let body: Record<string, unknown>;
    try { body = await request.json(); } catch { return Response.json({ error: 'Invalid JSON' }, { status: 400 }); }
    if (!body || body.stage !== 'Won') return Response.json({ error: 'Stage must be Won' }, { status: 400 });
    const updated = await db.update(contacts).set({ stage: 'Won' }).where(and(eq(contacts.id, match[1]), eq(contacts.ownerId, userId))).returning({ id: contacts.id, name: contacts.name, email: contacts.email, stage: contacts.stage });
    return updated.length ? Response.json(updated[0]) : Response.json({ error: 'Not found' }, { status: 404 });
  }
  return Response.json({ error: 'Not found' }, { status: 404 });
}

export const html = `
<main>
  <h1>Team CRM</h1>
  <form id="contact-form">
    <label for="contact-name">Name</label><input id="contact-name" name="name" required>
    <label for="contact-email">Email</label><input id="contact-email" name="email" type="email" required>
    <button type="submit">Add contact</button>
  </form>
  <p id="error" role="alert"></p>
  <label for="search">Search</label><input id="search" type="search">
  <table><thead><tr><th>Name</th><th>Email</th><th>Stage</th><th>Actions</th></tr></thead><tbody id="contacts"></tbody></table>
</main>
<script>
(() => {
  let contacts = [];
  const form = document.getElementById('contact-form');
  const search = document.getElementById('search');
  const error = document.getElementById('error');
  const rows = document.getElementById('contacts');
  async function api(path, options) {
    const response = await fetch(path, options);
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'Request failed');
    return data;
  }
  function render() {
    rows.replaceChildren();
    const query = search.value.toLowerCase();
    for (const contact of contacts.filter(c => c.name.toLowerCase().includes(query) || c.email.toLowerCase().includes(query))) {
      const row = document.createElement('tr');
      for (const value of [contact.name, contact.email, contact.stage]) {
        const cell = document.createElement('td'); cell.textContent = value; row.append(cell);
      }
      const cell = document.createElement('td');
      const button = document.createElement('button'); button.textContent = 'Mark won'; button.disabled = contact.stage === 'Won';
      button.addEventListener('click', async () => {
        error.textContent = ''; button.disabled = true;
        try {
          const updated = await api('/api/contacts/' + encodeURIComponent(contact.id), { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ stage: 'Won' }) });
          contacts = contacts.map(c => c.id === updated.id ? updated : c); render();
        } catch (e) { error.textContent = e.message; button.disabled = false; }
      });
      cell.append(button); row.append(cell); rows.append(row);
    }
  }
  search.addEventListener('input', render);
  form.addEventListener('submit', async event => {
    event.preventDefault(); error.textContent = '';
    const button = form.querySelector('button'); button.disabled = true;
    try {
      const contact = await api('/api/contacts', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: form.elements.name.value, email: form.elements.email.value }) });
      contacts.push(contact); form.reset(); render();
    } catch (e) { error.textContent = e.message; }
    finally { button.disabled = false; }
  });
  api('/api/contacts').then(data => { contacts = data; render(); }).catch(e => { error.textContent = e.message; });
})();
</script>`;
