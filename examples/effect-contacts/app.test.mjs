import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { chromium, expect, request } from '@playwright/test'
import { sessionPost, startSandbox } from 'ta-sdk/testing'

const root = dirname(fileURLToPath(import.meta.url))
const path = (id) => '/api/workspaces/' + encodeURIComponent(id) + '/contacts'
const contact = { name: 'Mira Lane', email: 'mira@example.test' }
const secret = randomBytes(32).toString('hex')

async function json(response, status = 200) {
  assert.equal(response.status(), status)
  return response.json()
}

test('tenant-aware Effect Worker', { timeout: 90_000 }, async (t) => {
  await using app = await startSandbox({
    main: join(root, 'worker.ts'),
    migrations: join(root, 'migrations'),
    bindings: { AUTH_SECRET: secret, ORIGIN: '' },
  })
  async function client() {
    const c = await request.newContext({ baseURL: app.origin, extraHTTPHeaders: { Origin: app.origin } })
    t.after(() => c.dispose())
    return c
  }
  async function account(name) {
    const http = await client()
    const data = { name, email: name + '@example.test', password: randomBytes(18).toString('hex') }
    const { user } = await json(await http.post('/api/auth/sign-up/email', { data }))
    const { id } = await json(await http.get('/api/me'))
    assert.equal(id, user.id)
    const list = async (workspace = id) => json(await http.get(path(workspace)))
    const add = (workspace, data) => http.post(path(workspace), { data })
    return { http, id, list, add, data }
  }

  await t.test('public page and authenticated API have separate access rules', async () => {
    const http = await client()
    const page = await http.get('/')
    assert.equal(page.status(), 200)
    assert.equal(page.headers()['cache-control'], 'no-store')
    assert.equal((await http.get('/api/me')).status(), 401)
    assert.equal((await http.post(path('unknown'), { data: contact })).status(), 401)
  })

  const [owner, viewer, other] = await Promise.all(['owner', 'viewer', 'other'].map(account))
  const db = await app.database()
  const membership = (sql) => db.prepare(sql).bind(owner.id, viewer.id).run()

  await t.test('parallel requests keep the authenticated actor per request', async () => {
    await Promise.all(
      Array.from({ length: 24 }, async (_, i) => {
        const { http, id } = [owner, viewer, other][i % 3]
        assert.deepEqual(await json(await http.get('/api/me')), { id })
      }),
    )
  })

  await t.test('validate origin and payload, then persist a normalized row', async () => {
    assert.equal(
      (
        await owner.http.post(path(owner.id), {
          headers: { Origin: 'https://other.example.test' },
          data: contact,
        })
      ).status(),
      403,
    )
    for (const data of [{}, { ...contact, email: 'invalid' }, { ...contact, name: '   ' }]) {
      assert.equal((await owner.add(owner.id, data)).status(), 400)
    }
    assert.deepEqual(await owner.list(), [])
    assert.deepEqual(
      await json(
        await owner.add(owner.id, {
          name: '  Mira Lane ',
          email: ' MIRA@EXAMPLE.TEST ',
        }),
      ),
      contact,
    )
    assert.deepEqual(await owner.list(), [contact])
  })

  await t.test('a requested workspace or forged role does not grant membership', async () => {
    assert.deepEqual(await other.list(), [])
    assert.deepEqual(await json(await other.http.get(path(owner.id)), 403), { _tag: 'Forbidden' })
    const forged = {
      ...contact,
      name: 'Intruder',
      userId: owner.id,
      role: 'owner',
      permissions: ['contacts:add'],
    }
    assert.deepEqual(await json(await other.add(owner.id, forged), 403), { _tag: 'Forbidden' })
    assert.deepEqual(await json(await other.add(other.id, { ...forged, workspaceId: owner.id })), {
      name: 'Intruder',
      email: contact.email,
    })
    assert.deepEqual(await owner.list(), [contact])
    assert.deepEqual(await other.list(), [{ name: 'Intruder', email: contact.email }])
  })

  await t.test('a viewer can read shared contacts and write only in their private workspace', async () => {
    await membership("INSERT INTO workspace_members VALUES (?, ?, 'viewer')")
    assert.deepEqual(await viewer.list(owner.id), [contact])
    assert.deepEqual(await viewer.list(), [])
    const another = { name: 'Theo Hart', email: 'theo@example.test' }
    assert.deepEqual(await json(await viewer.add(owner.id, another), 403), { _tag: 'Forbidden' })
    assert.deepEqual(await json(await viewer.add(viewer.id, another)), another)
    assert.deepEqual(await owner.list(), [contact])
    await membership("UPDATE workspace_members SET role = 'editor' WHERE workspace_id = ? AND user_id = ?")
    assert.deepEqual(await json(await viewer.add(owner.id, another)), another)
    assert.deepEqual(await owner.list(), [contact, another])
    await membership('DELETE FROM workspace_members WHERE workspace_id = ? AND user_id = ?')
    assert.equal((await viewer.http.get(path(owner.id))).status(), 403)
    assert.equal((await viewer.add(owner.id, contact)).status(), 403)
    assert.deepEqual(await viewer.list(), [another])
  })

  await t.test('the UI and a direct signed-in POST enforce the same workspace permission', async () => {
    const browser = await chromium.launch()
    try {
      const page = await browser.newPage({ baseURL: app.origin })
      page.setDefaultTimeout(6000)
      const account = 'browser@example.test'
      const password = randomBytes(18).toString('hex')
      const button = (name) => page.getByRole('button', { name, exact: true })
      const enter = async (action) => {
        await page.getByLabel('Email', { exact: true }).fill(account)
        await page.getByLabel('Password').fill(password)
        await button(action).click()
        await expect(button('Add contact')).toBeVisible()
      }
      await page.goto('/')
      await enter('Register')
      const { id } = await json(await page.request.get('/api/me'))
      const add = async (name) => {
        await page.getByLabel('Contact name').fill(name)
        await page.getByLabel('Contact email').fill('private@example.test')
        await button('Add contact').click()
      }
      await add('Private browser contact')
      await expect(page.getByText('Private browser contact')).toBeVisible()
      await add('Replacement')
      await expect(page.getByRole('status')).toHaveText('Duplicate contact')
      await button('Sign out').click()
      await enter('Sign in')
      await expect(page.getByText('Private browser contact')).toBeVisible()
      assert.deepEqual(await json(await sessionPost(page, path(id), contact)), contact)
      await db.prepare("INSERT INTO workspace_members VALUES (?, ?, 'viewer')").bind(owner.id, id).run()
      await page.goto('/?workspace=' + encodeURIComponent(owner.id))
      await expect(page.getByText(/viewer ·/)).toBeVisible()
      await expect(page.getByText('Theo Hart')).toBeVisible()
      await expect(button('Add contact')).toBeHidden()
      await expect(page.getByText('Private browser contact')).toHaveCount(0)
      const before = await owner.list()
      const denied = await sessionPost(page, path(owner.id), { name: 'Forbidden', email: 'new@example.test' })
      assert.deepEqual(await json(denied, 403), { _tag: 'Forbidden' })
      assert.deepEqual(await owner.list(), before)
      await page.getByRole('link', { name: 'My workspace' }).click()
      await expect(page.getByText('Private browser contact')).toBeVisible()
      await expect(page.getByText('Theo Hart')).toHaveCount(0)
    } finally {
      await browser.close()
    }
  })

  await t.test('two signed-in sessions race on one normalized key without overwriting it', async () => {
    const device = await client()
    await json(await device.post('/api/auth/sign-in/email', { data: owner.data }))
    const email = 'same@example.test'
    const responses = await Promise.all([
      device.post(path(owner.id), { data: { name: 'First', email: ' SAME@example.test ' } }),
      owner.add(owner.id, { name: 'Second', email }),
    ])
    assert.deepEqual(responses.map((r) => r.status()).sort(), [200, 409])
    const winner = await json(responses.find((r) => r.status() === 200))
    assert.deepEqual(
      await json(
        responses.find((r) => r.status() === 409),
        409,
      ),
      { _tag: 'DuplicateContact' },
    )
    assert.equal(winner.email, email)
    await app.reload()
    assert.deepEqual(
      (await owner.list()).filter((row) => row.email === email),
      [winner],
    )
    assert.deepEqual(await json(await device.get(path(owner.id))), await owner.list())
    await json(await device.post('/api/auth/sign-out', { data: {} }))
    assert.equal((await device.get(path(owner.id))).status(), 401)
  })

  await t.test('provider errors expose only the typed public error', async () => {
    // Break this disposable database only, after every persistence check.
    await (await app.database()).prepare('DROP TABLE contacts').run()
    assert.deepEqual(await json(await owner.http.get(path(owner.id)), 500), { _tag: 'DatabaseError' })
  })
})
