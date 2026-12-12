import { test, expect, login, relogin } from './fixture.mjs'
import { sessionPost } from 'ta-sdk/testing'

const root = '/api/auth/organization/'
const send = (page, organizationId, email, role, extra) =>
  sessionPost(page, root + 'invite-member', {
    organizationId,
    email,
    role,
    ...extra,
  })
const accept = (page, invitationId) => sessionPost(page, root + 'accept-invitation', { invitationId })
const roster = (page, email) => page.getByRole('row').filter({ hasText: email })
const inviteButton = (page) => page.getByRole('button', { name: 'Send invitation' })
const role = (page) => page.getByRole('combobox', { name: 'Role', exact: true })
const org = (page) => page.getByRole('combobox', { name: 'Organization', exact: true })
const admin = 'admin@example.test'
const manager = 'manager@example.test'
const member = 'member@example.test'

async function create(page, name) {
  await page.getByLabel('Workspace name').fill(name)
  await page.getByRole('button', { name: 'Create organization' }).click()
  await expect(org(page).locator('option:checked')).toHaveText(name)
  await expect(roster(page, admin)).toContainText('admin')
  await expect(inviteButton(page)).toBeVisible()
  return org(page).inputValue()
}

async function invite(page, services, email, target) {
  const previous = services.inbox.length
  await page.getByLabel('Invite email').fill(email)
  await role(page).selectOption(target)
  await inviteButton(page).click()
  await expect.poll(() => services.inbox.length).toBe(previous + 1)
  await expect(page.getByRole('status')).toHaveText('Invitation sent')
  const mail = services.inbox.at(-1)
  expect(mail.email).toBe(email)
  expect(mail.role).toBe(target)
  expect(new URL(mail.url).origin).toBe(new URL(page.url()).origin)
  return mail
}

async function join(page, mail) {
  await page.goto(mail.url)
  await page.getByRole('button', { name: 'Accept invitation' }).click()
  await expect(roster(page, mail.email).getByRole('cell', { name: mail.role, exact: true })).toBeVisible()
}

async function team(page, id) {
  const res = await page.request.get(root + 'get-full-organization?organizationId=' + id)
  expect(res.status()).toBe(200)
  const team = await res.json()
  return {
    members: team.members.map((m) => [m.user.email, m.role]).sort(),
    pending: team.invitations
      .filter((i) => i.status === 'pending')
      .map((i) => [i.email, i.role])
      .sort(),
  }
}

test('admins invite managers, members have read-only access, and both memberships persist', async ({
  page,
  browser,
  baseURL,
  services,
}) => {
  await login(page, admin)
  const id = await create(page, 'Acme')
  const lead = await browser.newPage({ baseURL })
  const viewer = await browser.newPage({ baseURL })
  await login(lead, manager)
  await join(lead, await invite(page, services, manager, 'manager'))
  await login(viewer, member)
  await join(viewer, await invite(page, services, member, 'member'))
  await relogin(viewer, member)
  await expect(roster(viewer, manager)).toContainText('manager')
  await expect(inviteButton(viewer)).toBeHidden()
  for (const target of ['member', 'manager']) {
    expect((await send(viewer, id, 'forbidden@example.test', target)).status()).toBe(403)
  }
  expect((await send(page, id, 'forbidden@example.test', 'admin')).status()).toBe(403)
  await page.reload()
  await expect(roster(page, member)).toContainText('member')
  expect(await team(page, id)).toEqual({
    members: [
      [admin, 'admin'],
      [manager, 'manager'],
      [member, 'member'],
    ],
    pending: [],
  })
  expect(services.inbox).toHaveLength(2)
  await lead.close()
  await viewer.close()
})

test('a rejected email leaves no pending invitation and the same address can be retried', async ({
  page,
  services,
}) => {
  await login(page, admin)
  const id = await create(page, 'Acme')
  services.mailAvailable = false
  await page.getByLabel('Invite email').fill(member)
  await role(page).selectOption('member')
  await inviteButton(page).click()
  await expect(page.getByRole('status')).toHaveText('Delivery failed. Try again.')
  expect((await team(page, id)).pending).toEqual([])
  expect(services.inbox).toHaveLength(0)
  services.mailAvailable = true
  await invite(page, services, member, 'member')
  expect((await team(page, id)).pending).toEqual([[member, 'member']])
})

test('upgrade the policy on populated data without losing invitations or crossing organizations', async ({
  page,
  browser,
  baseURL,
  services,
  sandbox,
}) => {
  await sandbox.redeploy({ adminOnly: true })
  await login(page, admin)
  const foreign = await create(page, 'Other')
  const id = await create(page, 'Acme')
  const lead = await browser.newPage({ baseURL })
  await login(lead, manager)
  await join(lead, await invite(page, services, manager, 'manager'))
  const pending = await invite(page, services, 'pending@example.test', 'manager')
  const before = await team(page, id)
  expect(before).toEqual({
    members: [
      [admin, 'admin'],
      [manager, 'manager'],
    ],
    pending: [[pending.email, 'manager']],
  })
  await expect(inviteButton(lead)).toBeHidden()
  expect((await send(lead, id, member, 'member')).status()).toBe(403)
  expect(services.inbox).toHaveLength(2)

  // Replace code in the same runtime. No seed data or migrations run again.
  await sandbox.redeploy()
  await lead.reload()
  await expect(inviteButton(lead)).toBeVisible()
  await expect(role(lead).locator('option')).toHaveText(['member'])
  expect(await team(page, id)).toEqual(before)
  for (const target of ['manager', 'admin', 'manager,member', ['manager', 'member']]) {
    expect((await send(lead, id, 'another@example.test', target)).status()).toBe(403)
  }
  expect((await send(lead, id, pending.email, 'member', { resend: true })).status()).toBe(403)
  expect((await send(lead, foreign, member, 'member')).status()).toBe(403)
  expect(await team(page, id)).toEqual(before)
  expect(services.inbox).toHaveLength(2)

  const apiMember = 'api-member@example.test'
  expect((await send(lead, id, apiMember, 'member')).status()).toBe(200)
  expect(services.inbox.at(-1).email).toBe(apiMember)
  const mail = await invite(lead, services, member, 'member')
  const recipient = await browser.newPage({ baseURL })
  await login(recipient, member)
  await join(recipient, mail)
  await expect(inviteButton(recipient)).toBeHidden()
  const existing = await browser.newPage({ baseURL })
  await login(existing, pending.email)
  await join(existing, pending)
  await relogin(page, admin)
  await org(page).selectOption(id)
  await expect(
    roster(page, pending.email).getByRole('cell', { name: 'manager', exact: true }),
  ).toBeVisible()
  await expect(roster(page, member).getByRole('cell', { name: 'member', exact: true })).toBeVisible()
  await org(page).selectOption(foreign)
  await expect(roster(page, admin)).toBeVisible()
  await expect(roster(page, member)).toHaveCount(0)
  expect(await team(page, foreign)).toEqual({ members: [[admin, 'admin']], pending: [] })
  expect(services.inbox).toHaveLength(4)
  await Promise.all([lead.close(), recipient.close(), existing.close()])
})

test('invitation links require the recipient, expire and cannot be accepted twice', async ({
  page,
  browser,
  baseURL,
  services,
  sandbox,
}) => {
  await login(page, admin)
  const id = await create(page, 'Acme')
  const mail = await invite(page, services, member, 'member')
  const token = new URLSearchParams(new URL(mail.url).hash.slice(1)).get('invite')
  expect((await accept(page, token)).status()).toBe(403)
  expect((await team(page, id)).members).toHaveLength(1)
  const recipient = await browser.newPage({ baseURL })
  await recipient.goto(mail.url)
  await recipient.getByLabel('Email').fill(member)
  await recipient.getByLabel('Password').fill('test-only-password')
  await recipient.getByRole('button', { name: 'Register' }).click()
  await recipient.getByRole('button', { name: 'Accept invitation' }).click()
  await expect(roster(recipient, member)).toBeVisible()
  expect((await accept(recipient, token)).status()).toBe(400)
  const old = await invite(page, services, 'expired@example.test', 'member')
  const expired = await browser.newPage({ baseURL })
  await login(expired, old.email)
  await (
    await sandbox.database()
  )
    .prepare('UPDATE invitation SET expiresAt = 1 WHERE email = ?')
    .bind(old.email)
    .run()
  await expired.goto(old.url)
  await expired.getByRole('button', { name: 'Accept invitation' }).click()
  await expect(expired.getByRole('status')).toHaveText('Request denied')
  expect((await team(page, id)).members).toEqual([
    [admin, 'admin'],
    [member, 'member'],
  ])
  await Promise.all([expired.close(), recipient.close()])
})
