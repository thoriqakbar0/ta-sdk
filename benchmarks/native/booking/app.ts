import { and, eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/d1';
import { bookings } from './schema';

export async function handle(request: Request, db: D1Database, userId: string): Promise<Response> {
  if (!userId) return Response.json({ error: 'Unauthorized' }, { status: 401 });
  const path = new URL(request.url).pathname;
  const orm = drizzle(db);
  if (request.method === 'GET' && path === '/api/slots') {
    const booking = await orm.select().from(bookings).where(eq(bookings.slotId, '10')).get();
    return Response.json([booking
      ? booking.userId === userId
        ? { id: '10', status: 'mine', bookingId: booking.id }
        : { id: '10', status: 'unavailable' }
      : { id: '10', status: 'available' }]);
  }
  if (request.method === 'POST' && path === '/api/slots/10/book') {
    const bookingId = crypto.randomUUID();
    const created = await orm.insert(bookings)
      .values({ slotId: '10', id: bookingId, userId })
      .onConflictDoNothing({ target: bookings.slotId })
      .returning({ id: bookings.id }).get();
    return created
      ? Response.json({ bookingId: created.id }, { status: 201 })
      : Response.json({ error: 'Unavailable' }, { status: 409 });
  }
  const match = path.match(/^\/api\/bookings\/([^/]+)$/);
  if (request.method === 'DELETE' && match) {
    const removed = await orm.delete(bookings)
      .where(and(eq(bookings.id, match[1]!), eq(bookings.userId, userId)))
      .returning({ id: bookings.id }).get();
    return removed
      ? new Response(null, { status: 204 })
      : Response.json({ error: 'Booking not found' }, { status: 404 });
  }
  return Response.json({ error: 'Not found' }, { status: 404 });
}

export const html = `
<main>
  <h1>Appointment booking</h1>
  <section aria-label="Appointment slot">
    <h2>10:00 UTC</h2>
    <p id="booking-status" role="status">Loading…</p>
    <button id="booking-action" type="button" hidden>Book</button>
  </section>
</main>
<script>
(() => {
  const status = document.getElementById('booking-status');
  const action = document.getElementById('booking-action');
  let slot;
  function render() {
    status.textContent = slot.status === 'mine' ? 'Your booking' : slot.status === 'unavailable' ? 'Unavailable' : 'Available';
    action.hidden = slot.status === 'unavailable';
    action.textContent = slot.status === 'mine' ? 'Cancel' : 'Book';
    action.disabled = false;
  }
  async function refresh() {
    const response = await fetch('/api/slots');
    if (!response.ok) throw new Error('Could not load appointments');
    [slot] = await response.json();
    render();
  }
  action.addEventListener('click', async () => {
    action.disabled = true;
    try {
      const response = await fetch(slot.status === 'mine' ? '/api/bookings/' + encodeURIComponent(slot.bookingId) : '/api/slots/10/book', {
        method: slot.status === 'mine' ? 'DELETE' : 'POST'
      });
      if (response.status === 409) {
        slot = { id: '10', status: 'unavailable' };
        render();
        return;
      }
      if (!response.ok) throw new Error('Could not update booking');
      await refresh();
    } catch (error) {
      status.textContent = error.message;
      action.disabled = false;
    }
  });
  refresh().catch(error => { status.textContent = error.message; });
})();
</script>
`;
