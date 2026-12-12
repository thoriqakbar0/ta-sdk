import { parseArgs } from 'node:util'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { resolve } from 'node:path'
import { apps, usesService } from './catalog.ts'
import { score } from './checks.mjs'
import { reportPage } from './report.mjs'

const usage = `Usage: npm run -s bench -- [inspect|verify] [--app ${apps.join('|')}|all] [--variant native] [--repeat 1..99] [--json]

inspect  List briefs, code, checks, services and native Alchemy declarations.
verify   Type-check, check native resource wiring and run Playwright locally (default).
--repeat re-runs each scenario on fresh data. It does not generate new builds.`

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    variant: { type: 'string', default: 'native' },
    app: { type: 'string', default: 'all' },
    repeat: { type: 'string', default: '1' },
    json: { type: 'boolean' },
    help: { type: 'boolean', short: 'h' },
  },
})
const { variant, app, repeat, json } = values
const [action = 'verify'] = positionals
if (values.help) {
  console.log(usage)
  process.exit(0)
}
if (
  positionals.length > 1 ||
  !['verify', 'inspect'].includes(action) ||
  !/^[a-z][a-z0-9-]*$/.test(variant) ||
  ![...apps, 'all'].includes(app) ||
  !/^[1-9]\d?$/.test(repeat)
) {
  if (json) console.log(JSON.stringify({ passed: false, problems: [usage] }))
  else console.error(usage)
  process.exit(2)
}

const root = 'benchmarks/' + variant
const selected = app === 'all' ? [...apps] : [app]
const providers = {
  organizations: 'captured inbox',
  billing: 'simulated hosted checkout and signed events',
  ai: 'scripted streaming provider',
  jobs: 'local Cloudflare Queue and delivery recorder',
}
const catalog = selected.map((name) => ({
  name,
  brief: 'benchmarks/specs/' + name + '.md',
  implementation: root + '/' + name + '/app.ts',
  checks: 'benchmarks/tests/' + name + '.spec.mjs',
  services: usesService(name) ? providers[name] : 'none beyond local auth and D1',
  verify: `npm run bench -- verify --variant ${variant} --app ${name}`,
}))

async function resources() {
  // Never import a candidate's stack into the evaluator process.
  if (variant !== 'native') return null
  const { inspectResources } = await import('./native/inspect.mjs')
  const workers = await inspectResources()
  return Object.fromEntries(selected.map((name) => [name, workers[name]]))
}

if (action === 'inspect') {
  try {
    if (!existsSync(root + '/worker.ts')) throw new Error('Missing Worker for variant ' + variant)
    const graph = await resources()
    if (graph) for (const entry of catalog) entry.resources = graph[entry.name]
  } catch (error) {
    if (json) console.log(JSON.stringify({ passed: false, problems: [error.message] }))
    else console.error(error.message)
    process.exit(2)
  }
  if (json)
    console.log(
      JSON.stringify(
        {
          variant,
          worker: root + '/worker.ts',
          stack: existsSync(root + '/alchemy.run.ts') ? root + '/alchemy.run.ts' : null,
          apps: catalog,
        },
        null,
        2,
      ),
    )
  else
    for (const entry of catalog)
      console.log(
        [
          entry.name + '  ' + entry.brief,
          entry.implementation + ' → ' + entry.checks,
          ...(entry.resources
            ? [
                'Alchemy · ' +
                  [
                    entry.resources.worker,
                    entry.resources.database,
                    entry.resources.queue,
                    entry.resources.consumer,
                  ]
                    .filter(Boolean)
                    .join(' · '),
                'Config · ' + entry.resources.config.join(', '),
              ]
            : []),
          entry.services,
          entry.verify + '\n',
        ].join('\n  '),
      )
  process.exit(0)
}

function fingerprint() {
  const hash = createHash('sha256')
  function include(path) {
    hash.update(path).update('\0').update(readFileSync(path)).update('\0')
  }
  for (const file of [
    'package.json',
    'package-lock.json',
    'tsconfig.json',
    'benchmarks/run.mjs',
    'benchmarks/checks.mjs',
    'benchmarks/report.mjs',
    'benchmarks/catalog.ts',
    'benchmarks/playwright.config.mjs',
  ])
    include(file)
  for (const folder of [root, 'src', 'benchmarks/tests', 'benchmarks/fixtures', 'benchmarks/specs']) {
    for (const file of readdirSync(folder, { recursive: true }).sort()) {
      if (/\.(ts|mjs|sql|md|js|html|css|tsx|json)$/.test(file)) include(folder + '/' + file)
    }
  }
  return hash.digest('hex')
}

const started = new Date().toISOString()
mkdirSync('benchmarks/results', { recursive: true })
const dir = mkdtempSync('benchmarks/results/' + started.replaceAll(':', '-') + '-' + variant + '-')
const summary = {
  started,
  variant,
  app,
  repeats: Number(repeat),
  node: process.version,
  environment: 'local workerd + D1 + Chromium',
  services: Object.fromEntries(catalog.map((c) => [c.name, c.services])),
  rerun: `npm run bench -- verify --variant ${variant} --app ${app} --repeat ${repeat}`,
  summaryPath: dir + '/summary.json',
  reportPath: dir + '/report.html',
  checks: [],
  problems: [],
  passed: false,
}
function run(cli, args) {
  const result = spawnSync(process.execPath, [cli, ...args], {
    stdio: json ? ['ignore', 2, 2] : 'inherit',
    env: {
      ...process.env,
      BENCH_VARIANT: variant,
      BENCH_JSON: resolve(dir, 'playwright.json'),
      BENCH_OUTPUT: resolve(dir, 'artifacts'),
    },
  })
  if (result.error) throw result.error
  return result.status === 0
}

try {
  if (!existsSync(root + '/worker.ts')) throw new Error('Missing Worker for variant ' + variant)
  summary.sourceSha256 = fingerprint()
  // A broken submission in a different variant must not affect this one.
  writeFileSync(
    dir + '/tsconfig.json',
    JSON.stringify({
      extends: resolve('tsconfig.json'),
      include: [
        resolve('src/**/*.ts'),
        resolve(root, '**/*.ts'),
        resolve('benchmarks/catalog.ts'),
        resolve('benchmarks/fixtures/*.ts'),
      ],
      compilerOptions: { typeRoots: [resolve('node_modules/@types'), resolve('node_modules')] },
    }),
  )
  summary.typecheck = run('node_modules/typescript/bin/tsc', [
    '--project',
    dir + '/tsconfig.json',
    '--noEmit',
  ])
  if (summary.typecheck) {
    summary.resources = await resources()
    const ok = run('node_modules/@playwright/test/cli.js', [
      'test',
      '-c',
      'benchmarks/playwright.config.mjs',
      '--repeat-each',
      repeat,
      ...(app === 'all' ? [] : ['--project', app]),
    ])
    const report = JSON.parse(readFileSync(dir + '/playwright.json', 'utf8'))
    Object.assign(summary, score(report, selected, Number(repeat)))
    if (!ok) summary.problems.push('Playwright exited unsuccessfully')
    if (fingerprint() !== summary.sourceSha256) summary.problems.push('Source changed during verification')
  } else summary.problems.push('TypeScript check failed')
} catch (error) {
  summary.problems.push(error.message)
}
summary.passed = summary.problems.length === 0 && summary.checks.length > 0
writeFileSync(summary.reportPath, reportPage(summary))
writeFileSync(summary.summaryPath, JSON.stringify(summary, null, 2) + '\n')
if (json) console.log(JSON.stringify(summary))
else {
  for (const problem of summary.problems) console.error(problem)
  console.log(resolve(summary.reportPath))
  console.log(resolve(summary.summaryPath))
}
if (!summary.passed) process.exitCode = 1
