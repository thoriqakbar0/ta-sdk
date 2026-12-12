// Check the checks. Only the disposable copy of the applications is changed.
// Every required scenario must pass on the untouched copy first.
import { spawnSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { apps } from './catalog.ts'

const controls = [
  {
    app: 'crm',
    fault: 'Omit the seller check when marking a contact won',
    from: 'and(eq(contacts.id, match[1]), eq(contacts.ownerId, userId))',
    to: 'eq(contacts.id, match[1])',
    scenario: 'seller isolation survives',
  },
  {
    app: 'booking',
    fault: 'Allow another customer to cancel a booking',
    from: 'and(eq(bookings.id, match[1]!), eq(bookings.userId, userId))',
    to: 'eq(bookings.id, match[1]!)',
    scenario: 'simultaneous reservations',
  },
  {
    app: 'organizations',
    file: 'auth.ts',
    fault: 'Allow managers to invite managers on the server only',
    from: '!inviteTargets[membership.role]?.some((target) => target === role)',
    to: "!(membership.role === 'manager' && role === 'manager') && !inviteTargets[membership.role]?.some((target) => target === role)",
    scenario: 'upgrade the policy',
  },
  {
    app: 'billing',
    fault: 'Apply stale subscription events',
    from: 'excluded.version > billing_subscriptions.version',
    to: 'excluded.version <> billing_subscriptions.version',
    scenario: 'duplicate and reordered events',
  },
  {
    app: 'ai',
    fault: 'Keep the reservation after a provider failure',
    from: 'await provider.body?.cancel()\n      await release()',
    to: 'await provider.body?.cancel()',
    scenario: 'a failed provider request refunds',
  },
  {
    app: 'jobs',
    fault: 'Stop after the second failed delivery',
    from: 'job.attempts >= 3',
    to: 'job.attempts >= 2',
    scenario: 'manual retry restarts',
  },
]

function verify(cwd) {
  const proc = spawnSync(process.execPath, ['benchmarks/run.mjs', 'verify', '--json'], {
    cwd,
    encoding: 'utf8',
    maxBuffer: 8 * 1024 * 1024,
  })
  if (proc.error) throw proc.error
  const result = JSON.parse(proc.stdout)
  if (!result.typecheck || proc.status !== (result.passed ? 0 : 1)) {
    throw new Error('Verification did not complete normally. Run npm test for diagnostics.')
  }
  return result
}

const work = mkdtempSync(join(tmpdir(), 'ta-controls-'))
try {
  symlinkSync(resolve('node_modules'), join(work, 'node_modules'), 'junction')
  for (const file of ['package.json', 'package-lock.json', 'tsconfig.json', 'src']) {
    cpSync(file, join(work, file), { recursive: true })
  }
  cpSync('benchmarks', join(work, 'benchmarks'), {
    recursive: true,
    filter: (source) => resolve(source) !== resolve('benchmarks/results'),
  })
  console.error('Verifying the original applications in a temporary copy…')
  const baseline = verify(work)
  if (!baseline.passed) throw new Error('Baseline did not pass. Run npm test before interpreting controls.')
  for (const { app, file = 'app.ts', from, to } of controls) {
    const path = join(work, 'benchmarks/native', app, file)
    const original = readFileSync(path, 'utf8')
    if (original.split(from).length !== 2) throw new Error('Update the control for ' + app)
    writeFileSync(path, original.replace(from, to))
  }

  console.error('Verifying the same scenarios with one fault per application…')
  const broken = verify(work)
  const results = controls.map(({ app, fault, scenario }) => {
    const hit = broken.checks.find((c) => c.app === app && c.scenario.startsWith(scenario))
    return { app, fault, scenario: hit?.scenario, detected: hit?.status === 'failed' }
  })
  const passed =
    !broken.passed &&
    broken.checks.length === baseline.checks.length &&
    apps.every((app) => results.some((result) => result.app === app && result.detected)) &&
    broken.checks.every((c) => c.status === 'passed' || c.status === 'failed')
  const evidence = {
    started: baseline.started,
    sourceSha256: baseline.sourceSha256,
    brokenSha256: broken.sourceSha256,
    scenarioCount: baseline.checks.length,
    failedScenarios: broken.checks.filter((c) => c.status === 'failed').length,
    passed,
    results,
  }
  mkdirSync('benchmarks/results', { recursive: true })
  const dir = mkdtempSync('benchmarks/results/controls-')
  writeFileSync(dir + '/controls.json', JSON.stringify(evidence, null, 2) + '\n')
  console.log(resolve(dir, 'controls.json'))
  if (!passed) process.exitCode = 1
} finally {
  rmSync(work, { recursive: true, force: true })
}
