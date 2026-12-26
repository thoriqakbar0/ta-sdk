import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { verifyFiles } from '../src/cloudflare/verify.ts'
import { approve, links } from '../src/deploy.ts'

const account = 'a'.repeat(32)
const target = {
  migrations: [], unsaved: false, operations: ['CreateTask', 'ListTask'],
  account, stage: 'staging', path: '',
  name: 'crm-staging', origin: 'https://crm-staging.demo.workers.dev' }

test('preview and refusal never authorize changes, replacements stop before confirmation', async () => {
  const summary = { create: 2, update: 0, run: 0, replace: 0, delete: 0, adopted: 0, orphaned: 0, noop: 0 }
  const plan = { summary, resources: [], actions: [] }
  const never = async () => assert.fail('unexpected confirmation')
  assert.equal(await approve(target, plan, true, never), false)
  assert.equal(await approve(target, plan, false, async () => false), false)
  assert.equal(await approve(target, plan, false, async () => true), true)
  summary.replace++
  await assert.rejects(approve(target, plan, false, never), /destructive/)
  const output = links(target, { databaseId: 'abc' })
  assert.ok(output.includes(target.origin))
  assert.ok(output.includes(account + '/workers/services/view/crm-staging/production'))
  assert.ok(output.includes(account + '/storage/d1/abc'))
})

test('plan and run the Contact starter on D1', t => exercise(t, 'Contact'))
test('plan and run a custom Project model on D1', t => exercise(t, 'Project'))
test('plan and run Project and Task with a relationship on D1', t => exercise(t, 'Project', true))

async function exercise(t: TestContext, first: 'Contact' | 'Project', multiple = false) {
  const root = mkdtempSync(join(tmpdir(), 'ta-cloud-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const app = join(root, 'crm')
  const cli = join(import.meta.dirname, '../src/ta.ts')
  const run = (args: string[], cwd = app) => execFileSync(process.execPath, [cli, ...args], {
    cwd, env: { PATH: process.env.PATH, HOME: root }, stdio: 'pipe',
  })
  run(['new', 'crm'], root)
  run(['make:model', first])
  if (first === 'Project') {
    writeFileSync(join(app, 'models/Project.ts'), `import { model, text } from '@ta-sdk/db'
export const Project = model('Project', { title: text.min(3).unique().editable() })
`)
  }
  writeFileSync(join(app, 'local.sqlite'), 'never-upload-this')
  writeFileSync(join(app, 'ta.deploy.json'), JSON.stringify({ staging: {
    account, subdomain: 'demo', registration: 'open',
  } }))
  const plan = () => run(['deploy', '--stage', 'staging', '--plan'])
  assert.throws(() => run(['deploy']), /No default stage/)
  assert.throws(plan, /CLOUDFLARE_ACCOUNT_ID/)
  if (multiple) {
    writeFileSync(join(app, 'models/Task.ts'), `import { belongsTo, model } from '@ta-sdk/db'
import { editableText } from '../fields.ts'
import { Project } from './Project.ts'
export const Task = model('Task', {
  description: editableText(),
  project: belongsTo(Project).editable(),
}).actions({ rename: { set: ['description'] } })
`)
  }
  const secret = randomUUID()
  const outputText = execFileSync(process.execPath, [
    '--import', join(import.meta.dirname, 'cloudflare-fixture.mjs'),
    cli, 'deploy', '--stage', 'staging', '--plan',
  ], {
    cwd: app, encoding: 'utf8', env: {
      HOME: root, PATH: process.env.PATH,
      CLOUDFLARE_ACCOUNT_ID: account, CLOUDFLARE_API_TOKEN: randomUUID(),
      BETTER_AUTH_SECRET: secret, ALCHEMY_STATE_PASSPHRASE: randomUUID(),
    },
  })
  assert.match(outputText, /create Cloudflare\.D1Database/)
  assert.match(outputText, /create Cloudflare\.Worker/)
  assert.match(outputText, /No changes applied/)
  assert.ok(!outputText.includes(secret))
  const folder = join(app, '.ta-cloudflare/staging')
  const sql = readFileSync(join(folder, 'migrations/0001_models.sql'), 'utf8')
  assert.doesNotMatch(sql, /INSERT|never-upload-this|local-editor/i)
  assert.ok(outputText.includes('Create' + first + ', List' + first))
  if (first === 'Project') {
    assert.match(sql, /CREATE TABLE "project"/)
    assert.match(sql, /CREATE UNIQUE INDEX "project_title_unique"/)
    assert.doesNotMatch(sql + outputText, /contact/i)
  }
  if (multiple) {
    assert.match(sql, /CREATE TABLE "task"/)
    assert.match(outputText, /CreateTask, ListTask/)
    assert.doesNotMatch(outputText, /RenameTask/)
  }
  const entry = join(folder, 'worker.ts')
  const db = createRequire(join(import.meta.dirname, '../../db/package.json'))
  const ui = createRequire(join(import.meta.dirname, '../../interface/package.json'))
  const { Miniflare } = db('miniflare')
  const { build } = await import(ui.resolve('vite'))
  const result = await build({
    configFile: false, publicDir: false, logLevel: 'warn',
    resolve: { conditions: ['workerd', 'worker', 'browser', 'module', 'production'] },
    build: {
      write: false, target: 'es2024', lib: { entry, formats: ['es'] },
      rolldownOptions: { external: /^node:/, output: { codeSplitting: false } },
    },
  })
  const { output } = Array.isArray(result) ? result[0] : result
  assert.equal(output.length, 1)
  const contents = output[0].code
  assert.doesNotMatch(contents, /never-upload-this|local-editor|ta\.local\.ts/)
  const origin = target.origin
  const worker = new Miniflare({ workers: [{ config: {
    name: target.name, compatibilityDate: '2026-12-01', compatibilityFlags: ['nodejs_compat'],
    env: {
      DB: { type: 'd1', id: 'test' }, APP_ORIGIN: { type: 'text', value: origin },
      BETTER_AUTH_SECRET: { type: 'text', value: randomUUID() },
    },
    manifest: { mainModule: 'index.mjs', modulesRoot: '/',
      modules: { 'index.mjs': { type: 'esm', contents } } },
  } }] })
  t.after(() => worker.dispose())
  const database = await worker.getD1Database('DB')
  const statements = sql.trim().split(/;\s*$/m).filter(Boolean)
  await database.batch(statements.map(sql => database.prepare(sql)))
  async function post(path: string, input: object, cookie = '', status = 200) {
    const response = await worker.dispatchFetch(origin + '/api/' + path, {
      method: 'POST',
      headers: { origin, cookie, 'content-type': 'application/json' }, body: JSON.stringify(input),
    })
    if (response.status !== status) {
      assert.fail(path + ' ' + response.status + ' ' + await response.text())
    }
    return response
  }
  const signup = async (name: string) => (await post('auth/SignUp', {
    name, email: name + '@example.com', password: randomUUID(),
  })).headers.getSetCookie().map((s: string) => s.split(';')[0]).join('; ')

  const create = 'Create' + first
  const list = 'List' + first
  const input = first === 'Contact' ? { name: 'Maya' } : { title: 'Alpha' }
  await post(create, input, '', 403)
  const ana = await signup('Ana')

  const items = async (operation: string, cookie: string) =>
    (await (await post(operation, {}, cookie)).json()).items
  assert.deepEqual(await items(list, ana), [])
  if (first === 'Project') await post(create, { title: 'x' }, ana, 400)

  const saved = await (await post(create, input, ana)).json()
  const [row] = await items(list, ana)
  assert.equal(row.id, saved.id)
  assert.equal(row.name ?? row.title, input.name ?? input.title)

  const zoe = await signup('Zoe')
  assert.deepEqual(await items(list, zoe), [])
  if (multiple) {
    await post('CreateTask', { projectId: row.id, description: 'Review' }, ana)
    assert.equal((await items('ListTask', ana))[0].projectId, row.id)
    assert.deepEqual(await items('ListTask', zoe), [])
    await post('RenameTask', {}, ana, 404)

    writeFileSync(join(app, 'models/Task.ts'), "import '../ta.local.ts'\n")
    assert.throws(plan, /must not import local configuration/)
    return
  }
  writeFileSync(join(folder, 'migrations/0002_bad.sql'), 'SELECT 1')
  assert.throws(plan, /Unexpected migration/)
}

test('regeneration preserves manual edits', async t => {
  const { writeGenerated } = await import('../src/cloudflare/outputs.ts')
  const folder = mkdtempSync(join(tmpdir(), 'ta-schema-'))
  t.after(() => rmSync(folder, { recursive: true, force: true }))
  const worker = join(folder, 'worker.ts')
  const sql = join(folder, 'migrations/0001_models.sql')
  const render = (version: string) => writeGenerated(folder, new Map([[worker, version], [sql, version]]))

  await render('first')
  await render('second')
  assert.equal(readFileSync(sql, 'utf8'), 'second')

  writeFileSync(worker, 'manual')
  await assert.rejects(render('second'), /Review edits/)
  assert.equal(readFileSync(worker, 'utf8'), 'manual')

  const migrations = [{ name: '0001_models.sql', sql: 'second' }]
  await verifyFiles(worker, migrations)
  writeFileSync(sql, 'changed while waiting')
  await assert.rejects(verifyFiles(worker, migrations), /Migration changed/)
})
