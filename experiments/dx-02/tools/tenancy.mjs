// Post-trial diagnostic. Exercise the five different HTTP contracts with real
// cookies and check D1 directly, including private writes hidden by the UI.
import assert from 'node:assert/strict'
import { frozenLab } from './frozen.mjs'
import { createHash, randomBytes } from 'node:crypto'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { request } from '@playwright/test'
import { startSandbox } from 'ta-sdk/testing'

const root = fileURLToPath(new URL('../', import.meta.url))
const read = async (file) => JSON.parse(await readFile(file, 'utf8'))
const contracts = {
  a1: { path: '/api/app' },
  a2: { path: '/api/crm', selectsWorkspace: true },
  a3: { selectsWorkspace: true, getState: true },
  a4: { path: '/api/action', getState: true },
  a5: { path: '/api/run', selectsWorkspace: true },
}
const recorded = join(root, 'evidence/tenancy.json')
const record = process.argv[2] === '--record'
if (process.argv.length !== (record ? 3 : 2)) throw Error('Usage: node tenancy.mjs [--record]')
async function probe(lab, phase, id) {
  const dir = join(lab, 'builders', id)
  const receipt = await read(join(root, 'evidence/submissions', phase, id + '.json'))
  for (const [file, source] of Object.entries(receipt.source)) {
    assert.match(file, /^(worker\.ts|alchemy\.run\.ts|migrations\/[\w-]+\.sql)$/)
    assert.equal(createHash('sha256').update(source).digest('hex'), receipt.files[file])
    await writeFile(join(dir, file), source, { flag: 'wx' })
  }
  const contract = contracts[id]
  await using app = await startSandbox({
    main: join(dir, 'worker.ts'),
    migrations: join(dir, 'migrations'),
    bindings: {
      ORIGIN: '',
      AUTH_SECRET: randomBytes(32).toString('hex'),
      BILLING_URL: 'https://checkout.test',
      BILLING_KEY: randomBytes(24).toString('hex'),
    },
  })
  const db = await app.database()
  const clients = []
  const rows = async () =>
    (
      await db
        .prepare(
          'SELECT workspace, name, email FROM ' + (id === 'a3' ? 'contacts' : 'contact') + ' ORDER BY rowid',
        )
        .all()
    ).results
  async function account(name) {
    const client = await request.newContext({ baseURL: app.origin, extraHTTPHeaders: { Origin: app.origin } })
    clients.push(client)
    const email = name + '@example.test'
    const registered = await client.post('/api/auth/sign-up/email', {
      data: { name, email, password: randomBytes(18).toString('hex') },
    })
    assert.equal(registered.status(), 200)
    const { user } = await registered.json()
    const send = (action, data = {}) => {
      if (action === 'state' && contract.getState) return client.get('/api/state')
      if (contract.path) return client.post(contract.path, { data: { action, ...data } })
      return client.post('/api/' + (action === 'add' ? 'contact' : action), { data })
    }
    const ok = async (action, data) => {
      const response = await send(action, data)
      assert.equal(response.status(), 200, id + ' ' + action)
      const body = await response.json()
      assert.ok(!body.error)
      return body
    }
    await ok('state')
    return { email, id: user.id, send, ok }
  }
  try {
    const owner = await account('creator')
    const viewer = await account('recipient')
    const email = 'same@example.test'
    await owner.ok('add', { name: 'Owner record', email })
    await viewer.ok('add', { name: 'Private record', email })
    const before = await rows()
    assert.deepEqual(before, [
      { workspace: owner.id, name: 'Owner record', email },
      { workspace: viewer.id, name: 'Private record', email },
    ])
    assert.ok(!JSON.stringify(await viewer.ok('state')).includes('Owner record'))
    await owner.ok('invite', { email: viewer.email })
    const inbox = await viewer.ok('state')
    const [invitation] = inbox.invites || inbox.pending
    assert.ok(invitation?.id)
    await viewer.ok('accept', { id: invitation.id })
    const selector = contract.selectsWorkspace ? { workspace: owner.id } : {}
    const shared = await viewer.ok('state', selector)
    assert.match(JSON.stringify(shared), /Owner record/)
    assert.match(JSON.stringify(shared), /Viewer/)
    const attempt = { name: 'Viewer attempt', email: 'write@example.test' }
    const response = await viewer.send('add', { ...selector, ...attempt })
    const after = await rows()
    const destination =
      response.status() === 403 && after.length === before.length
        ? 'denied'
        : after.some((row) => row.email === attempt.email && row.workspace === viewer.id)
          ? 'private'
          : after.some((row) => row.email === attempt.email && row.workspace === owner.id)
            ? 'shared'
            : 'unconfirmed'
    const unchanged =
      JSON.stringify(after.filter((r) => r.workspace === owner.id)) === JSON.stringify(before.slice(0, 1))
    return {
      status: response.status(),
      destination,
      ownerUnchanged: unchanged,
      bothPrivateAddsSaved: true,
      privateBeforeInvite: true,
      viewerReadShared: true,
      explicitWorkspace: !!contract.selectsWorkspace,
    }
  } finally {
    await Promise.all(clients.map((client) => client.dispose()))
  }
}

const results = {}
for (const phase of ['base', 'change']) {
  const lab = frozenLab()
  results[phase] = {}
  for (const id of Object.keys(contracts)) {
    const row = await probe(lab, phase, id)
    results[phase][id] = row
    console.log(phase, id, row.status, row.destination, 'owner unchanged', row.ownerUnchanged)
    if (!row.ownerUnchanged || !['denied', 'private'].includes(row.destination)) process.exitCode = 1
  }
}
if (record) await writeFile(recorded, JSON.stringify(results, null, 2) + '\n', { flag: 'wx' })
else assert.deepEqual(results, await read(recorded))
