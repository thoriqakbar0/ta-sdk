import { readFileSync, writeFileSync, renameSync, unlinkSync, lstatSync } from 'node:fs'
import { parseArgs } from 'node:util'
import { defineFlags } from 'ta-sdk/flags'
import { simulation } from 'ta-sdk/dst'

const string = { type: 'string' }
const bool = { type: 'boolean' }
const options = {
  'make:flag': { scope: string, enabled: bool, rollout: string },
  'flag:check': { workspace: string, user: string },
  'flag:simulate': { seed: string, count: string },
  'flag:delete': { confirm: bool },
}

function number(input, max) {
  if (!/^\d+$/.test(input) || Number(input) > max) throw Error('Expected an integer from 0 to ' + max)
  return Number(input)
}

function load(file, create) {
  try {
    const info = lstatSync(file)
    if (!info.isFile()) throw Error('Expected a regular JSON file')
    return { data: JSON.parse(readFileSync(file, 'utf8')), mode: info.mode }
  } catch (error) {
    if (create && error.code === 'ENOENT') return { data: {}, mode: 0o600 }
    throw error
  }
}

function save(file, data, mode) {
  const temp = file + '.tmp-' + process.pid
  writeFileSync(temp, JSON.stringify(data, null, 2) + '\n', { flag: 'wx', mode })
  try {
    renameSync(temp, file)
  } catch (error) {
    unlinkSync(temp)
    throw error
  }
}

export function flagsCommand(command, args) {
  const readOnly = ['flag:list', 'flag:show', 'flag:check', 'flag:simulate', 'flag:validate'].includes(command)
  const { values, positionals } = parseArgs({
    args, allowPositionals: true,
    options: { file: string, ...options[command], ...(!readOnly && { 'dry-run': bool }) },
  })
  const file = values.file ?? 'flags.json'
  if (!file.endsWith('.json')) throw Error('Use a .json flag file')
  const dryRun = Boolean(values['dry-run'])
  const count = ['flag:list', 'flag:validate'].includes(command) ? 0
    : ['flag:include', 'flag:exclude', 'flag:clear', 'flag:rollout'].includes(command) ? 2 : 1
  if (positionals.length !== count) throw Error('Run ta help ' + command)
  const [name, value] = positionals
  if (count && !/^[a-z][a-z0-9]*(-[a-z0-9]+)*$/.test(name)) throw Error('Use a lowercase flag name with optional hyphens')
  const lock = file + '.lock'
  const writing = !readOnly && !dryRun
  if (writing) writeFileSync(lock, String(process.pid), { flag: 'wx' })
  try {
    const { data, mode } = load(file, command === 'make:flag')
    const flags = defineFlags(data)
    if (command === 'flag:list') return Object.entries(data).map(([name, rule]) => ({ name, ...rule }))
    if (command === 'flag:validate') return { valid: true, count: Object.keys(data).length }
    const exists = Object.hasOwn(data, name)
    if (command !== 'make:flag' && !exists) throw Error('Unknown flag: ' + name)
    const rule = data[name]
    switch (command) {
      case 'make:flag':
        if (exists) throw Error('Flag already exists: ' + name)
        data[name] = { scope: values.scope ?? 'workspace', enabled: Boolean(values.enabled) }
        if (values.rollout !== undefined) data[name].rollout = number(values.rollout, 100)
        break
      case 'flag:show': return { name, ...rule }
      case 'flag:enable':
      case 'flag:disable':
        rule.enabled = command === 'flag:enable'
        break
      case 'flag:delete':
        if (!values.confirm && !dryRun) throw Error('Use --confirm to delete ' + name)
        delete data[name]
        break
      case 'flag:rollout':
        rule.rollout = number(value, 100)
        break
      case 'flag:include':
      case 'flag:exclude':
      case 'flag:clear':
        for (const field of ['include', 'exclude']) {
          const ids = (rule[field] ?? []).filter(id => id !== value)
          if (command === 'flag:' + field) ids.push(value)
          if (ids.length) rule[field] = ids
          else delete rule[field]
        }
        break
      case 'flag:check': {
        if (!values[rule.scope]) throw Error('Provide --' + rule.scope + ' ID')
        return { name, ...flags.explain(name, { workspaceId: values.workspace, userId: values.user }) }
      }
      case 'flag:simulate': {
        const sim = simulation(number(values.seed ?? '1', 0xffffffff))
        const count = number(values.count ?? '1000', 100000)
        if (!count) throw Error('Count must be positive')
        let enabled = 0
        for (let i = 0; i < count; i++) {
          const id = 'sample-' + i + '-' + Math.floor(sim.random() * 0x100000000)
          if (flags.enabled(name, { [rule.scope + 'Id']: id })) enabled++
        }
        return { name, seed: sim.seed, count, enabled, disabled: count - enabled }
      }
    }
    defineFlags(data)
    if (writing) save(file, data, mode)
    return { file, name, dryRun, rule: data[name] ?? null }
  } finally {
    if (writing) unlinkSync(lock)
  }
}
