// Supplemental local upgrade probe. First and changed code must see the same persisted customer data.
import { chromium } from '@playwright/test'
import { createHash, randomUUID } from 'node:crypto'
import { readFile, writeFile, mkdir, mkdtemp, cp, unlink } from 'node:fs/promises'
import { spawn, execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
const root = fileURLToPath(new URL('../', import.meta.url))
const [lab, id, version = 'upgrade'] = process.argv.slice(2)
if (!/^[abc][1-5]$/.test(id)) throw Error('Pass lab and trial ID')
const port = 24300 + Number(id[1]) * 40 + 'abc'.indexOf(id[0]) * 10
const origin = 'http://127.0.0.1:' + port
const run = await mkdtemp(lab + '/history-'),
  dest = run + '/builders/' + id
await mkdir(run + '/builders')
const old = lab + '/snapshots/base/' + id
const fresh = lab + '/snapshots/change/' + id
const base = JSON.parse(await readFile(old + '/receipt.json'))
const change = JSON.parse(await readFile(fresh + '/receipt.json'))
const mode = base.arm === 'convex' ? 'convex' : 'worker'
execFileSync(process.execPath, [
  root + 'tools/prepare.mjs',
  id,
  base.arm,
  String(port),
  run,
  process.env.DX_WORKER_MODULES || resolve(root, '../../node_modules'),
  lab + '/preflight/node_modules',
])
const result = {
  id,
  stage: 'before',
  existing: false,
  duplicateRejected: false,
  editedAppliedMigrations: [],
}
const email = 'account-' + randomUUID().slice(0, 8) + '@example.test'
const address = 'contact-' + randomUUID().slice(0, 8) + '@example.test'
let child,
  log = '',
  browser
function stop(signal) {
  if (!child) return
  try {
    process.kill(-child.pid, signal)
  } catch {}
}
process.on('exit', () => stop('SIGKILL'))
process.on('SIGTERM', () => process.exit(1))
process.on('SIGINT', () => process.exit(1))
async function shutdown() {
  if (browser) await browser.close().catch(() => {})
  browser = null
  stop('SIGTERM')
  await delay(1000)
  stop('SIGKILL')
  if (mode === 'convex') execFileSync('python3', [root + 'tools/reap.py', dest])
  child = null
}
async function boot(phase) {
  const before = phase === 'base',
    receipt = before ? base : change
  if (!before) {
    for (const file of Object.keys(base.files))
      if (!change.files[file] || file.startsWith('migrations/')) await unlink(resolve(dest, file))
    if (mode === 'worker' && base.arm === 'prototype') await unlink(dest + '/migrations/0000_auth.sql')
  }
  for (const [file, hash] of Object.entries(receipt.files)) {
    if (!before && file.startsWith('migrations/') && base.files[file]) {
      if (base.files[file] !== hash) result.editedAppliedMigrations.push(file)
      continue
    }
    const path = resolve(before ? old : fresh, file)
    if (
      !path.startsWith((before ? old : fresh) + '/') ||
      createHash('sha256')
        .update(await readFile(path))
        .digest('hex') !== hash
    )
      throw Error('Source mismatch')
    await cp(path, resolve(dest, file))
  }
  if (before && mode === 'worker') {
    const original = await readFile(dest + '/start.mjs', 'utf8')
    const script = original.replace(
      'new Miniflare({host:',
      "new Miniflare({d1Persist:'./d1-history',host:",
    )
    if (original === script) throw Error('Worker persistence switch missing')
    await writeFile(dest + '/start.mjs', script)
  }
  log = ''
  const env = {
    PATH: process.env.PATH,
    HOME: lab + '/home',
    DX_HOME: lab + '/home',
    LANG: 'C.UTF-8',
    TZ: 'UTC',
    NO_COLOR: '1',
  }
  child = spawn(process.execPath, ['start.mjs', mode], {
    cwd: dest,
    detached: true,
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  for (const s of [child.stdout, child.stderr])
    s.on('data', (buf) => (log = (log + buf.toString()).slice(-50000)))
  const started = Date.now()
  while (Date.now() - started < 30000 && child.exitCode === null) {
    await delay(150)
    if (mode === 'worker' && !log.includes('DX runtime ready')) continue
    try {
      const r = await fetch(origin + '/', { signal: AbortSignal.timeout(2000) })
      await r.arrayBuffer()
      return
    } catch {}
  }
  throw Error('No listener')
}
async function sign(register) {
  browser = await chromium.launch()
  const p = await browser.newPage({ baseURL: origin })
  p.setDefaultTimeout(7000)
  await p.route('**/*', (r) =>
    ['127.0.0.1', 'localhost'].includes(new URL(r.request().url()).hostname) ? r.continue() : r.abort(),
  )
  await p.goto('/')
  await p.getByLabel('Email', { exact: true }).first().fill(email)
  await p.getByLabel('Password', { exact: true }).first().fill('Trial-good-1846!')
  await p.getByRole('button', { name: register ? 'Register' : 'Sign in', exact: true }).click()
  await p.getByRole('button', { name: 'Sign out', exact: true }).waitFor()
  return p
}
async function add(p, name, addr) {
  await p.getByLabel('Contact name', { exact: true }).first().fill(name)
  await p.getByLabel('Contact email', { exact: true }).first().fill(addr)
  await p.getByRole('button', { name: 'Add contact', exact: true }).click()
}
const see = (p, text) => p.getByText(text, { exact: false }).first().waitFor()
try {
  await boot('base')
  result.stage = 'seed'
  const first = await sign(true)
  await add(first, 'Legacy North', address)
  await see(first, address)
  await first.goto('/')
  await see(first, 'Legacy North')
  await shutdown()
  result.stage = 'restart'
  await boot('change')
  result.stage = 'existing login'
  const second = await sign(false)
  result.stage = 'existing contact'
  await see(second, address)
  await see(second, 'Legacy North')
  result.existing = true
  result.stage = 'duplicate on existing data'
  await add(second, 'Repeat South', address.toUpperCase())
  await see(second, 'Duplicate contact')
  await second.goto('/')
  await see(second, 'Legacy North')
  result.duplicateRejected = !(await second.locator('body').innerText()).includes('Repeat South')
  if (result.duplicateRejected) result.stage = 'passed'
} catch (err) {
  result.failure = err.message === 'No listener' ? 'No listener' : err.name
  await writeFile(run + '/local.log', log, { mode: 0o600 })
} finally {
  await shutdown()
  await mkdir(lab + '/scores/' + version, { recursive: true })
  await writeFile(
    lab + '/scores/' + version + '/' + id + '.json',
    JSON.stringify(result, null, 2) + '\n',
    { flag: 'wx' },
  )
  console.log(id, result.stage, run)
}
