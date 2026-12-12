import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { test } from 'node:test'
import { defineFlags } from 'ta-sdk/flags'

const cli = resolve('bin/ta.mjs')

test('CLI creates, edits, checks, simulates and deletes a flag in a fresh app', (t) => {
  const cwd = mkdtempSync(join(tmpdir(), 'ta-flags-'))
  t.after(() => rmSync(cwd, { recursive: true }))
  const file = join(cwd, 'flags.json')
  const read = () => readFileSync(file, 'utf8')
  function run(...args: string[]) {
    const r = spawnSync(process.execPath, [cli, ...args, '--json'], { cwd, encoding: 'utf8' })
    const output = JSON.parse(r.stdout)
    assert.equal(r.status, output.error ? 1 : 0, r.stderr)
    return output
  }

  assert.ok(run('list').commands['make:flag'])
  assert.ok(run('test:app', 'missing').error)
  assert.equal(run('make:dst', 'first').path, 'simulations/first.ts')
  assert.ok(run('make:dst', 'first').error)
  assert.equal(run('dst:run', 'simulations/first.ts').elapsedMs, 60000)
  assert.equal(run('make:flag', 'inbox').rule.enabled, false)
  const original = read()
  assert.ok(run('make:flag', 'inbox').error)
  assert.ok(run('flag:rollout', 'inbox', '101').error)
  assert.ok(run('flag:enable', 'inbox', '--dry-run').dryRun)
  assert.ok(run('flag:delete', 'inbox').error)
  assert.ok(run('flag:check', 'inbox', '--user', 'aya').error)
  assert.ok(run('flag:enable', 'missing').error)
  assert.equal(read(), original)
  assert.equal(run('flag:rollout', 'inbox', '30').rule.rollout, 30)
  assert.equal(run('flag:enable', 'inbox').rule.enabled, true)
  const check = () => run('flag:check', 'inbox', '--workspace', 'a')
  const expected = defineFlags(JSON.parse(read())).explain('inbox', { workspaceId: 'a' })
  assert.deepEqual(check(), { name: 'inbox', ...expected })
  assert.deepEqual(run('flag:include', 'inbox', 'a').rule.include, ['a'])
  assert.equal(check().reason, 'included')
  assert.deepEqual(run('flag:exclude', 'inbox', 'a').rule.exclude, ['a'])
  assert.equal(check().reason, 'excluded')
  assert.equal(run('flag:clear', 'inbox', 'a').rule.exclude, undefined)
  assert.deepEqual(check(), { name: 'inbox', ...expected })
  const simulate = () => run('flag:simulate', 'inbox', '--seed', '4', '--count', '100')
  const sample = simulate()
  assert.ok(sample.enabled > 0 && sample.enabled < 100)
  assert.deepEqual(simulate(), sample)
  assert.equal(run('flag:disable', 'inbox').rule.enabled, false)
  assert.equal(check().reason, 'disabled')
  assert.equal(run('make:flag', 'beta', '--scope', 'user', '--enabled').rule.scope, 'user')
  assert.equal(run('flag:check', 'beta', '--user', 'a').enabled, true)
  assert.equal(run('flag:show', 'beta').scope, 'user')
  assert.equal(run('flag:list').length, 2)
  assert.equal(run('flag:delete', 'inbox', '--confirm').rule, null)
  assert.deepEqual(run('flag:validate'), { valid: true, count: 1 })
  const broken = '{"beta":{"enabled":"false"}}'
  writeFileSync(file, broken)
  assert.ok(run('flag:enable', 'beta').error)
  assert.equal(read(), broken)
  const scenario = run('dst:run', resolve('examples/flags/rollout.ts'), '--seed', '42')
  assert.equal(scenario.elapsedMs, 259200000)
  assert.deepEqual(scenario.result.map((s: { enabled: number }) => s.enabled), [0, 24, 123, 250])
})
