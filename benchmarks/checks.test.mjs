import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { score } from './checks.mjs'
import { reportPage } from './report.mjs'
import { apps } from './catalog.ts'

function sample() {
  return {
    errors: [],
    stats: { expected: 3, duration: 15 },
    suites: [
      {
        suites: [
          {
            specs: ['create', 'edit', 'isolate'].map((id) => ({
              id,
              title: id,
              tests: [
                {
                  projectName: 'crm',
                  expectedStatus: 'passed',
                  status: 'expected',
                  results: [{ status: 'passed', duration: 5 }],
                },
              ],
            })),
          },
        ],
      },
    ],
  }
}
const evaluate = (report) => score(report, ['crm'], 1)

test('only complete first-attempt checks pass', () => {
  const original = sample()
  assert.deepEqual(evaluate(original).problems, [])
  for (const change of [
    (test) => {
      test.results = []
    },
    (test) => {
      test.results[0].status = 'skipped'
    },
    (test) => {
      test.results[0].status = 'timedOut'
    },
    (test) => {
      test.results[0].status = 'failed'
      test.expectedStatus = 'failed'
    },
    (test) => {
      test.results.unshift({ status: 'failed' })
    },
    (test) => {
      test.status = 'flaky'
    },
    (test) => {
      test.projectName = 'booking'
    },
  ]) {
    const report = sample()
    change(report.suites[0].suites[0].specs[0].tests[0])
    assert.ok(evaluate(report).problems.length)
  }
})

test('missing projects, scenarios, repetitions and suite errors fail closed', () => {
  assert.ok(score(sample(), ['crm', 'ai'], 1).problems.length)
  assert.ok(score(sample(), ['crm'], 2).problems.length)
  const report = sample()
  report.suites[0].suites[0].specs.pop()
  report.stats.expected--
  assert.ok(evaluate(report).problems.length)
  assert.ok(evaluate({ ...sample(), errors: [{ message: 'setup failed' }] }).problems.length)
})

test('inspection gives usable file paths and no secret values', () => {
  const result = execFileSync(process.execPath, ['benchmarks/run.mjs', 'inspect', '--json'], {
    encoding: 'utf8',
    env: { ...process.env, BILLING_WEBHOOK_SECRET: 'fixture-value-must-not-appear' },
  })
  assert.ok(!result.includes('fixture-value-must-not-appear'))
  const catalog = JSON.parse(result)
  assert.deepEqual(
    catalog.apps.map((app) => app.name),
    apps,
  )
  assert.ok(existsSync(catalog.worker) && existsSync(catalog.stack))
  for (const app of catalog.apps) {
    for (const path of [app.brief, app.implementation, app.checks]) assert.ok(existsSync(path), path)
    const graph = app.resources
    assert.equal(graph.worker, app.name)
    assert.equal(graph.database, app.name + '-db')
    assert.ok(graph.bindings.includes('DB'))
    assert.ok(graph.config.includes(app.name.toUpperCase() + '_AUTH_SECRET'))
    assert.ok(existsSync(graph.main) && existsSync(graph.migrations))
    if (app.name === 'jobs') {
      assert.equal(graph.queue, 'Deliveries')
      assert.equal(graph.consumer, 'DeliverReports')
      assert.equal(graph.maxRetries, 2)
    } else assert.ok(!graph.bindings.includes('JOBS'))
    if (app.name === 'billing') {
      assert.ok(graph.config.includes('BILLING_WEBHOOK_SECRET'))
      assert.ok(graph.config.includes('BILLING_PRO_PRICE_ID'))
    }
  }
})

test('unknown applications, traversal and non-positive repetition counts fail before running', () => {
  for (const args of [
    ['--app', 'missing'],
    ['--variant', '../native'],
    ['--repeat', '0'],
  ]) {
    const proc = spawnSync(process.execPath, ['benchmarks/run.mjs', ...args])
    assert.equal(proc.status, 2)
  }
})

test('the local report treats scenario titles as text and keeps raw traces out', () => {
  const run = evaluate(sample())
  run.checks[0].scenario = '<img src=x onerror="alert()">'
  const page = reportPage({
    ...run,
    services: { crm: 'local' },
    started: '2026-12-12T00:00:00Z',
    variant: 'native',
    repeats: 1,
    passed: true,
    rawTrace: 'private-body',
  })
  assert.match(page, /&lt;img/)
  assert.doesNotMatch(page, /<img|private-body/)
})

test('sandbox reload preserves data, rebuilds code and rejects unbound outbound requests', async () => {
  const { startSandbox } = await import('ta-sdk/testing')
  const { mkdtemp, writeFile, rm } = await import('node:fs/promises')
  const { tmpdir } = await import('node:os')
  const { join } = await import('node:path')
  const temp = await mkdtemp(join(tmpdir(), 'ta-worker-'))
  const main = join(temp, 'worker.ts')
  try {
    await writeFile(join(temp, '01_schema.sql'), 'CREATE TABLE item (id INTEGER PRIMARY KEY, label TEXT);')
    await writeFile(join(temp, '02_data.sql'), "INSERT INTO item(label) VALUES ('one; two');")
    await writeFile(
      main,
      `export default { async fetch(request, {DATA}) {
      if (new URL(request.url).pathname === '/external') return fetch('https://unbound.invalid/')
      return Response.json(await DATA.prepare('SELECT label FROM item ORDER BY id').all())
    } }`,
    )
    const config = { main, migrations: temp, databaseBinding: 'DATA' }
    await using sandbox = await startSandbox(config)
    const db = await sandbox.database()
    await db.prepare('INSERT INTO item(label) VALUES (?)').bind('three').run()
    const response = await fetch(sandbox.origin)
    assert.deepEqual((await response.json()).results, [{ label: 'one; two' }, { label: 'three' }])
    assert.equal((await fetch(sandbox.origin + '/external')).status, 503)
    await writeFile(
      main,
      `export default { async fetch(request, {DATA}) {
      return Response.json(await DATA.prepare('SELECT COUNT(*) AS n FROM item').first())
    } }`,
    )
    await sandbox.reload()
    assert.deepEqual(await (await fetch(sandbox.origin)).json(), { n: 2 })
    await using independent = await startSandbox(config)
    assert.deepEqual(await (await fetch(independent.origin)).json(), { n: 1 })
  } finally {
    await rm(temp, { recursive: true, force: true })
  }
})

test('a blocked origin cannot masquerade as a permission denial', async () => {
  const { sessionPost } = await import('ta-sdk/testing')
  const origin = 'https://app.example.test'
  let reason = 'FORBIDDEN'
  let posts = 0
  const page = {
    url: () => origin + '/team',
    request: {
      async post(url, options) {
        posts++
        assert.equal(url, origin + '/invite')
        assert.deepEqual(options, { headers: { Origin: origin }, data: { role: 'member' }, maxRedirects: 0 })
        return { status: () => 403, json: async () => ({ code: reason }) }
      },
    },
  }
  const send = (path = '/invite') => sessionPost(page, path, { role: 'member' })
  assert.equal((await send()).status(), 403)
  for (reason of ['MISSING_OR_NULL_ORIGIN', 'INVALID_ORIGIN']) {
    await assert.rejects(send(), /before the permission check/)
  }
  await assert.rejects(send('//other.example.test/invite'), /current origin/)
  assert.equal(posts, 3)
})

test('migrated D1 columns, primary keys and unique constraints match the Drizzle tables', async () => {
  const { getTableConfig } = await import('drizzle-orm/sqlite-core')
  const { startSandbox } = await import('ta-sdk/testing')
  await using sandbox = await startSandbox({
    main: 'benchmarks/native/worker.ts',
    migrations: 'benchmarks/native/migrations',
  })
  const db = await sandbox.database()

  async function checkTable(table) {
    const { name, columns, primaryKeys, indexes } = getTableConfig(table)
    const key = primaryKeys[0]?.columns ?? columns.filter((column) => column.primary)
    const expected = columns.map((column) => ({
      name: column.name,
      type: column.getSQLType().toUpperCase(),
      notnull: Number(column.notNull),
      pk: key.indexOf(column) + 1,
      dflt_value: column.hasDefault
        ? typeof column.default === 'string'
          ? "'" + column.default.replaceAll("'", "''") + "'"
          : String(column.default)
        : null,
    }))
    const actual = await db
      .prepare('SELECT name, type, [notnull], pk, dflt_value FROM pragma_table_info(?) ORDER BY cid')
      .bind(name)
      .all()
    assert.deepEqual(actual.results, expected, 'Columns or primary key differ for ' + name)

    const unique = [
      ...columns.filter((column) => column.isUnique).map((column) => [column.name]),
      ...indexes
        .filter((index) => index.config.unique)
        .map((index) => index.config.columns.map((column) => column.name)),
    ]
    const constraints = await db
      .prepare(
        `
      SELECT i.name, c.name AS col FROM pragma_index_list(?) i JOIN pragma_index_info(i.name) c
      WHERE i.[unique] = 1 AND i.origin != 'pk' ORDER BY i.seq, c.seqno
    `,
      )
      .bind(name)
      .all()
    const actualKeys = Object.values(Object.groupBy(constraints.results, (row) => row.name)).map((rows) =>
      rows.map((row) => row.col),
    )
    assert.deepEqual(actualKeys.sort(), unique.sort(), 'Unique constraints differ for ' + name)
  }

  for (const app of apps) {
    if (app === 'organizations') continue // Better Auth owns this schema.
    const tables = await import('./native/' + app + '/schema.ts')
    for (const table of Object.values(tables)) await checkTable(table)
  }

  // Prove a uniqueness regression is visible even before an app writes a row.
  await db.prepare('DROP INDEX contacts_owner_email').run()
  const { contacts } = await import('./native/crm/schema.ts')
  await assert.rejects(checkTable(contacts), /Unique constraints differ for contacts/)
})
