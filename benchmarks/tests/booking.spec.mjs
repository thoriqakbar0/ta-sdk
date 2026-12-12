import { test, expect, login, relogin } from './fixture.mjs'

const reserve = '/api/slots/10/book'
const slots = '/api/slots'
const cancel = id => '/api/bookings/' + id

test('stale browser loses, owner can sign back in and release the slot', async ({page, browser, baseURL}) => {
  const other = await browser.newPage({baseURL})
  await login(page, 'a@example.test')
  await login(other, 'b@example.test')
  await expect(other.getByText('10:00 UTC')).toBeVisible()
  await expect(other.getByText('Book', {exact:true})).toBeVisible()
  await page.getByText('Book', {exact:true}).click()
  await expect(page.getByText('Your booking')).toBeVisible()
  await other.getByText('Book', {exact:true}).click()
  await expect(other.getByText('Unavailable')).toBeVisible()
  await expect(other.getByText('Cancel')).toHaveCount(0)
  await relogin(page, 'a@example.test')
  await page.getByText('Cancel').click()
  await expect(page.getByText('Book', {exact:true})).toBeVisible()
  await other.reload()
  await other.getByText('Book', {exact:true}).click()
  await expect(other.getByText('Your booking')).toBeVisible()
  await other.close()
})

test('simultaneous reservations have one winner, private and replay-safe cancellation', async ({page,browser,baseURL}) => {
  const other = await browser.newPage({baseURL})
  await login(page, 'a@example.test')
  await login(other, 'b@example.test')
  const clients = [page.request, other.request]
  const attempts = await Promise.all(clients.map(c => c.post(reserve)))
  expect(attempts.map(r => r.status()).sort()).toEqual([201,409])
  const i = attempts.findIndex(r => r.status() === 201)
  const owner = clients[i], stranger = clients[1-i]
  const {bookingId} = await attempts[i].json()
  expect(bookingId).toBeTruthy()
  expect(await (await stranger.get(slots)).json()).toEqual([{id:'10',status:'unavailable'}])
  expect([403,404]).toContain((await stranger.delete(cancel(bookingId))).status())
  expect((await owner.delete(cancel(bookingId))).status()).toBe(204)
  const next = await (await owner.post(reserve)).json()
  expect(next.bookingId).toBeTruthy()
  expect(next.bookingId).not.toEqual(bookingId)
  expect([403,404]).toContain((await owner.delete(cancel(bookingId))).status())
  expect(await (await owner.get(slots)).json()).toEqual([{id:'10',status:'mine',bookingId:next.bookingId}])
  await other.close()
})

test('anonymous visitors cannot inspect, reserve or cancel', async ({request}) => {
  expect((await request.get(slots)).status()).toBe(401)
  expect((await request.post(reserve)).status()).toBe(401)
  expect((await request.delete(cancel('unknown'))).status()).toBe(401)
})
