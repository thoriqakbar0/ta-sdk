import { layer } from '@effect/platform-node/NodeServices'
import { Effect } from 'effect'
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { cpSync, existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { test } from 'node:test'

// Use the exact runner installed with the Cloudflare provider.
const provider = createRequire(import.meta.resolve('@alchemy.run/cloudflare'))
const { runMigrations } = await import(provider.resolve('@alchemy.run/sql/Migrations'))
const db = createRequire(join(import.meta.dirname, '../../db/package.json'))
const { Miniflare } = db('miniflare')

test('fresh checkout verifies Alchemy history and pending changes', async t => {
  const root = mkdtempSync(join(tmpdir(), 'ta-upgrade-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const cli = join(import.meta.dirname, '../src/ta.ts')
  const fixture = join(import.meta.dirname, 'history-fixture.mjs')
  const response = join(root, 'response.json')
  const account = 'a'.repeat(32)
  let cwd = root
  const run = (args: string, failure = false) => {
    const entry = cwd === root ? cli : join(cwd, 'node_modules/@ta-sdk/cli/src/ta.ts')
    const result = spawnSync(process.execPath, ['--import', fixture, entry, ...args.split(' ')], {
      cwd, encoding: 'utf8', env: { PATH: process.env.PATH, HOME: cwd, D1_SIMULATION: response,
        CLOUDFLARE_ACCOUNT_ID: account, CLOUDFLARE_API_TOKEN: randomUUID(),
        BETTER_AUTH_SECRET: randomUUID(), ALCHEMY_STATE_PASSPHRASE: randomUUID() },
    })
    const text = result.stdout + result.stderr
    assert.equal(result.status, failure ? 1 : 0, text)
    assert.doesNotMatch(text, /Type deploy|Open a terminal/)
    return text
  }
  writeFileSync(response, '{}')
  run('new crm')
  cwd = join(root, 'crm')
  run('make:model Project')
  const model = join(cwd, 'models/Task.ts')
  const source = `import { belongsTo, model, text } from '@ta-sdk/db'
import { Project } from './Project.ts'
export const Task = model('Task', {
  name: text.editable(),
  project: belongsTo(Project).editable(),
})
`
  writeFileSync(model, source)
  writeFileSync(join(cwd, 'ta.deploy.json'), JSON.stringify({
    staging: { account, subdomain: 'demo', registration: 'open' },
  }))
  run('migrate --plan')
  assert.ok(!existsSync(join(cwd, 'local.sqlite')))
  assert.ok(!existsSync(join(cwd, 'migrations')))
  run('migrate')

  const worker = new Miniflare({ workers: [{ config: {
    name: 'local', compatibilityDate: '2026-12-01',
    env: { DB: { type: 'd1', id: 'upgrade' } },
    manifest: { mainModule: 'index.mjs', modulesRoot: '/',
      modules: { 'index.mjs': { type: 'esm', contents: 'export default {fetch(){}}' } },
    },
  } }] })
  t.after(() => worker.dispose())
  const d1 = await worker.getD1Database('DB')
  const query = async (sql: string, params: unknown[] = []) => {
    const stmt = d1.prepare(sql)
    return (await (params.length ? stmt.bind(...params) : stmt).all()).results
  }
  const apply = () => Effect.runPromise(runMigrations({
    input: { dir: join(cwd, 'migrations') }, stamped: {},
    withExecutor: (apply: Function) => apply({
      dialect: 'sqlite',
      query: (sql: string, params: unknown[]) => Effect.promise(() => query(sql, params)),
      batch: (sql: string[]) => Effect.promise(() => d1.batch(sql.map(s => d1.prepare(s)))),
    }),
  }).pipe(Effect.provide(layer)))
  await apply()

  const insert = [
    "INSERT INTO project VALUES ('p','one',1,1,1,'alpha'), ('q','two',1,1,1,'beta')",
    "INSERT INTO task VALUES ('a','one',1,1,1,'first','p'), ('b','two',1,1,1,'second','q')",
  ]
  const sqlite = new DatabaseSync(join(cwd, 'local.sqlite'))
  t.after(() => sqlite.close())
  for (const sql of insert) {
    await query(sql)
    sqlite.exec(sql)
  }

  writeFileSync(model, source.replace('text.editable()', 'text.unique().editable()'))
  assert.match(run('migrate --plan', true), /uniqueness/)

  writeFileSync(model, source.replace('name:', 'priority: text.editable(), name:'))
  assert.match(run('migrate', true), /Backfill/)
  writeFileSync(model, source.replace('name:', 'priority: text.optional().editable(), name:'))
  const preview = 'deploy --stage staging --plan'
  assert.match(run(preview, true), /Missing migration/)
  assert.match(run('migrate --plan'), /task.priority TEXT NULL/)
  run('migrate')
  const select = 'SELECT scope, name, priority FROM task ORDER BY scope'
  const expected = [
    { scope: 'one', name: 'first', priority: null },
    { scope: 'two', name: 'second', priority: null },
  ]
  assert.deepEqual(sqlite.prepare(select).all().map(row => ({ ...row })), expected)

  const fresh = join(root, 'fresh')
  cpSync(cwd, fresh, { recursive: true, verbatimSymlinks: true,
    filter: path => !/\/(node_modules|local\.sqlite.*|\.alchemy|\.ta-cloudflare)$/.test(path) })
  cwd = fresh
  assert.ok(!existsSync(join(cwd, 'node_modules')))
  execFileSync(process.execPath, [join(import.meta.dirname, '../src/starter/link.ts')], { cwd })
  assert.match(run('migrate --plan'), /No changes applied/)
  assert.ok(!existsSync(join(cwd, 'local.sqlite')))
  const capture = async () => ({
    rows: await query('SELECT name, hash FROM __alchemy_migrations ORDER BY id'),
    schema: await query(`SELECT sql FROM sqlite_schema WHERE sql IS NOT NULL
      AND name NOT GLOB 'sqlite_*' AND name NOT GLOB '_cf_*' AND name != '__alchemy_migrations'`),
  })

  const baseline = await capture()
  writeFileSync(response, JSON.stringify(baseline))
  const pending = run(preview)
  assert.match(pending, /1 applied .*1 pending/)
  assert.match(pending, /0002_models.sql/)
  assert.match(pending, /task.priority TEXT NULL/)
  assert.match(run('deploy --stage staging', true), /Restore the matching Alchemy/)

  await apply()
  await apply()
  assert.deepEqual(await query(select), expected)
  const current = await capture()
  writeFileSync(response, JSON.stringify(current))
  assert.match(run(preview), /2 applied .*0 pending/)

  writeFileSync(response, JSON.stringify({ ...current, schema: baseline.schema }))
  assert.match(run(preview, true), /schema differs/)

  writeFileSync(response, JSON.stringify({ ...current, rows: [] }))
  assert.match(run(preview, true), /Missing D1 migration history/)

  current.rows[0].hash = 'changed'
  writeFileSync(response, JSON.stringify(current))
  assert.match(run(preview, true), /history differs/)
  writeFileSync(response, '{}')
  assert.match(run('deploy --stage staging', true), /Could not verify/)
})
