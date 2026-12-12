// Replay saved app sources in a new lab with fresh credentials and databases.
// Run on a disposable machine with no live credentials. The Worker modules can
// come from an independent npm ci via DX_WORKER_MODULES.
import { execFileSync } from 'node:child_process'
import { cpSync, mkdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import { frozenLab } from './frozen.mjs'
import assert from 'node:assert/strict'

const root = fileURLToPath(new URL('../', import.meta.url))
const get = (path) => JSON.parse(readFileSync(path, 'utf8'))
const args = process.argv.slice(2)
if (args.some((arg) => arg !== '--extra') || args.length > 1) throw Error('Usage: node replay.mjs [--extra]')
const lab = frozenLab()
console.log('Replay lab', lab)
const ids = [1, 2, 3, 4, 5].map((n) => 'a' + n)
const expected = get(root + 'evidence/ledger.json')
const evidence = join(lab, 'evaluator/evidence')
mkdirSync(evidence)
cpSync(root + 'evidence/submissions', join(evidence, 'submissions'), { recursive: true })
const run = (path, ...args) => execFileSync(process.execPath, [path, lab, ...args], { stdio: 'inherit' })
const score = (phase, version) => run(root + 'tools/score.mjs', phase, version)
const mismatches = []
for (const phase of ['base', 'change']) {
  for (const id of ids) run(join(lab, 'evaluator/tools/materialize.mjs'), phase, id)
  score(phase, 'replay')
  if (args.includes('--extra')) {
    score(phase, 'diagnostics')
    run(root + 'tools/audit.mjs', phase)
  }
  for (const id of ids) {
    const actual = get(join(lab, 'scores/replay', phase, id + '.json'))
    const original = expected[phase][id].primary
    assert.equal(actual.id, id)
    assert.equal(actual.phase, phase)
    for (const [index, check] of Object.entries(original.checks)) {
      if (actual.checks[index]?.status !== check.status) mismatches.push({ phase, id, index })
    }
  }
}
if (args.includes('--extra')) score('change', 'upgrade')
if (args.includes('--extra')) {
  for (const phase of ['base', 'change']) {
    const types = get(join(lab, 'audit', phase + '.json'))
    for (const id of ids) {
      const row = expected[phase][id]
      const diagnostic = get(join(lab, 'scores/diagnostics', phase, id + '.json'))
      assert.deepEqual(diagnostic.checks, row.diagnostics.checks, id + ' ' + phase + ' diagnostics')
      assert.deepEqual(types[id], row.types, id + ' ' + phase + ' type audit')
      if (phase === 'change') assert.deepEqual(get(join(lab, 'scores/upgrade', id + '.json')), row.upgrade)
    }
  }
  console.log('All workspace, concurrency, upgrade and type checks matched.')
}
if (!mismatches.length) console.log('All 10 snapshots reproduced every original gate status.')
else {
  console.error('Different gate outcomes', mismatches)
  process.exitCode = 1
}
