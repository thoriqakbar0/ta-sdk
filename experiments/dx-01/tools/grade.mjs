import { grade } from './browser.mjs'
import { cp, readFile, mkdir, writeFile, mkdtemp } from 'node:fs/promises'
import { spawn, execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { createHash } from 'node:crypto'
const root = fileURLToPath(new URL('../', import.meta.url))
const [lab, phase, id, version = 'v1'] = process.argv.slice(2)
if (!['base', 'change'].includes(phase) || !/^[abc][1-5]$/.test(id))
  throw Error('Pass lab base|change trial-id version')
const input = resolve(lab, 'snapshots', phase, id)
const meta = JSON.parse(await readFile(input + '/receipt.json', 'utf8'))
const mode = meta.arm === 'convex' ? 'convex' : 'worker'
const diagnostics = version === 'diagnostics'
const sessions = version === 'session'
const port =
  version === 'same-port'
    ? Number(await readFile(resolve(lab, 'builders', id, 'port'), 'utf8'))
    : (sessions
        ? 21700
        : diagnostics
          ? 22800
          : version === 'replica'
            ? 26400
            : version === 'replay'
              ? 27700
              : 44000) +
      (phase === 'base' ? 0 : 500) +
      Number(id[1]) * 50 +
      'abc'.indexOf(id[0]) * 10
const origin = 'http://127.0.0.1:' + port
const labRun = await mkdtemp(resolve(lab, 'scoring-'))
await mkdir(labRun + '/builders')
execFileSync(process.execPath, [
  root + 'tools/prepare.mjs',
  id,
  meta.arm,
  String(port),
  labRun,
  process.env.DX_WORKER_MODULES || resolve(root, '../../node_modules'),
  resolve(lab, 'preflight/node_modules'),
])
const dest = labRun + '/builders/' + id
for (const [file, hash] of Object.entries(meta.files)) {
  const src = resolve(input, file)
  if (
    !src.startsWith(input + '/') ||
    createHash('sha256')
      .update(await readFile(src))
      .digest('hex') !== hash
  )
    throw Error('Source mismatch')
  await cp(src, resolve(dest, file))
}
const output = resolve(lab, 'scores', version, phase)
await mkdir(output, { recursive: true })
const env = {
  PATH: process.env.PATH,
  HOME: lab + '/home',
  DX_HOME: lab + '/home',
  LANG: 'C.UTF-8',
  TZ: 'UTC',
  NO_COLOR: '1',
}
const proc = spawn(process.execPath, ['start.mjs', mode], {
  cwd: dest,
  detached: true,
  env,
  stdio: ['ignore', 'pipe', 'pipe'],
})
let serverLog = ''
for (const s of [proc.stdout, proc.stderr])
  s.on('data', (buf) => {
    serverLog = (serverLog + buf.toString()).slice(-60000)
  })
function stop(signal) {
  try {
    process.kill(-proc.pid, signal)
  } catch {}
}
process.on('exit', () => stop('SIGKILL'))
process.on('SIGINT', () => process.exit(1))
process.on('SIGTERM', () => process.exit(1))
const start = Date.now()
const result = {
  id,
  phase,
  arm: meta.arm,
  submitted: meta.withinBudget,
  seconds: meta.seconds,
  ready: false,
  checks: {},
}
try {
  while (Date.now() - start < 30000 && proc.exitCode === null) {
    await delay(170)
    if (mode === 'worker' && !serverLog.includes('DX runtime ready')) continue
    try {
      const res = await fetch(origin + '/', { signal: AbortSignal.timeout(1500), redirect: 'manual' })
      await res.arrayBuffer()
      result.ready = true
      result.startupMs = Date.now() - start
      result.rootStatus = res.status
      break
    } catch {}
  }
  if (result.ready && sessions) result.checks = await (await import('./session.mjs')).grade(origin, phase)
  else if (result.ready && diagnostics) {
    result.checks[1] = await (await import('./workspace.mjs')).grade(origin)
    if (phase === 'change') {
      const race = await (await import('./race.mjs')).grade(origin)
      for (const [k, v] of Object.entries(race)) result.checks[1 + Number(k)] = v
    }
  } else if (result.ready) result.checks = await grade(origin, phase)
  else result.failure = proc.exitCode === null ? 'No listener in 30s' : 'App exited on launch'
} catch (error) {
  result.evaluatorError = error.name
  console.error(id, error.name, error.message.split('\n')[0].slice(0, 90))
  process.exitCode = 1
} finally {
  stop('SIGTERM')
  await delay(500)
  stop('SIGKILL')
  if (mode === 'convex' && process.platform === 'linux')
    execFileSync('python3', [root + 'tools/reap.py', dest])
  await writeFile(labRun + '/local.log', serverLog, { mode: 0o600 })
  const max = sessions
    ? phase === 'base'
      ? 3
      : 4
    : diagnostics
      ? phase === 'base'
        ? 1
        : 4
      : phase === 'base'
        ? 8
        : 10
  for (let i = 1; i <= max; i++) result.checks[i] ??= { status: 'blocked' }
  result.score = Object.values(result.checks).filter((c) => c.status === 'passed').length
  result.complete = result.score === max && result.submitted
  await writeFile(output + '/' + id + '.json', JSON.stringify(result, null, 2) + '\n', { flag: 'wx' })
  console.log(id, phase, result.score + '/' + max, result.failure || '', labRun)
}
