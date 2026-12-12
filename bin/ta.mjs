#!/usr/bin/env node
import { spawnSync } from 'node:child_process'
import { globSync, mkdirSync, writeFileSync } from 'node:fs'
import { parseArgs } from 'node:util'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const help = {
  'make:flag': 'NAME [--scope workspace|user] [--enabled] [--rollout PERCENT]',
  'flag:list': 'List all flags',
  'flag:validate': 'Validate all rules',
  'flag:show': 'NAME',
  'flag:enable': 'NAME',
  'flag:disable': 'NAME',
  'flag:rollout': 'NAME PERCENT',
  'flag:include': 'NAME ID',
  'flag:exclude': 'NAME ID',
  'flag:clear': 'NAME ID  Remove a targeting override',
  'flag:delete': 'NAME --confirm',
  'flag:check': 'NAME [--workspace ID] [--user ID]',
  'flag:simulate': 'NAME [--seed N] [--count N]',
  'make:dst': 'NAME  Create a simulation in simulations/',
  'dst:run': 'SCENARIO.ts [--seed N]  Run a trusted local scenario',
  'make:app': 'NAME  Create an Effect app in examples/',
  'test:app': 'NAME  Run tests for a generated app',
  dev: 'NAME  Start a local example',
  check: 'Run strict TypeScript checks',
  test: '[flags|inbox|effect|harness|all]  Default is all suites',
  inspect: '[--app NAME]  Inspect native benchmarks',
  verify: '[--app NAME] [--repeat N]  Verify native benchmarks',
}
const args = process.argv.slice(2)
const json = args.includes('--json')

function print(data) {
  if (json) console.log(JSON.stringify(data))
  else if (typeof data === 'string') console.log(data)
  else if (Array.isArray(data)) console.table(data)
  else console.log(JSON.stringify(data, null, 2))
}

function usage(name) {
  if (name && !Object.hasOwn(help, name)) throw Error('Unknown command: ' + name)
  const commands = name ? { [name]: help[name] } : help
  const options = 'Flag options: --file flags.json, --dry-run for edits. Use --json for machine-readable output.'
  if (json) return print({ commands, options })
  console.log('ta · SaaS development commands\n')
  for (const [key, value] of Object.entries(commands)) console.log('  ' + key.padEnd(18) + value)
  console.log('\n' + options)
}

function run(command, argv, structured = false) {
  const result = spawnSync(command, argv, {
    stdio: json ? ['ignore', 'pipe', 'inherit'] : 'inherit',
    encoding: 'utf8',
  })
  if (result.error) throw result.error
  const status = result.status ?? 1
  if (status) process.exitCode = status
  if (json && structured && result.stdout) return JSON.parse(result.stdout)
  return { passed: status === 0, output: result.stdout }
}

async function main() {
  const [command = 'list', ...rest] = args.filter(arg => arg !== '--json')
  if (['list', 'help', '-h', '--help'].includes(command)) return usage(rest[0])
  if (!Object.hasOwn(help, command)) throw Error('Unknown command: ' + command + '. Run ta list.')
  if (rest.includes('--help') || rest.includes('-h')) return usage(command)
  if (command.startsWith('flag:') || command === 'make:flag') {
    const { flagsCommand } = await import('./flags.mjs')
    return print(flagsCommand(command, rest))
  }
  if (command === 'dst:run') {
    const { positionals, values } = parseArgs({ args: rest, allowPositionals: true, options: { seed: { type: 'string', default: '1' } } })
    if (positionals.length !== 1 || !/^\d+$/.test(values.seed)) throw Error(help[command])
    const { simulation } = await import('ta-sdk/dst')
    const sim = simulation(Number(values.seed))
    const scenario = await import(pathToFileURL(resolve(positionals[0])).href)
    const result = await scenario.default(sim)
    return print({ seed: sim.seed, elapsedMs: sim.now(), result })
  }
  if (command === 'inspect' || command === 'verify') {
    const report = run(process.execPath, ['benchmarks/run.mjs', command, ...rest, ...(json ? ['--json'] : [])], true)
    if (json) print(report)
    return
  }
  if (['dev', 'make:app', 'make:dst', 'test:app'].includes(command)) {
    if (rest.length !== 1 || !/^[a-z][a-z0-9]*(-[a-z0-9]+)*$/.test(rest[0])) throw Error(help[command])
    if (command === 'make:dst') {
      const path = 'simulations/' + rest[0] + '.ts'
      mkdirSync('simulations', { recursive: true })
      writeFileSync(path, `import assert from 'node:assert/strict'
import type { simulation } from 'ta-sdk/dst'

export default function scenario(sim: ReturnType<typeof simulation>) {
  const workspaceId = 'team-' + Math.floor(sim.random() * 1000)
  sim.advance(60_000)
  assert.equal(sim.now(), 60_000)
  return { workspaceId }
}
`, { flag: 'wx' })
      return print({ path, run: 'ta dst:run ' + path + ' --seed 1' })
    }
    if (command === 'test:app') {
      const tests = globSync('examples/' + rest[0] + '/*.test.{ts,mjs}')
      if (!tests.length) throw Error('No app tests found for ' + rest[0])
      const result = run(process.execPath, ['--test', ...tests])
      if (json) print(result)
      return
    }
    if (command === 'dev' && json) throw Error('dev is interactive. Run it without --json.')
    const result = run(process.execPath, command === 'dev'
      ? ['examples/' + rest[0] + '/dev.mjs']
      : ['skills/ta-sdk/scripts/new-app.mjs', rest[0]], true)
    if (json) print(result)
    return
  }
  const suites = ['flags', 'inbox', 'effect', 'harness']
  const [suite = 'all'] = rest
  if (rest.length > (command === 'check' ? 0 : 1) || ![...suites, 'all'].includes(suite)) throw Error(help[command])
  const scripts = command === 'check' ? ['typecheck']
    : suite === 'all' ? [...suites.map(s => 'test:' + s), 'test'] : ['test:' + suite]
  const results = {}
  for (const script of scripts) results[script] = run('npm', ['run', '-s', script])
  if (json) print({ passed: !process.exitCode, results })
}

try {
  await main()
} catch (error) {
  if (json) print({ error: error.message })
  else console.error(error.message)
  process.exitCode = 1
}
