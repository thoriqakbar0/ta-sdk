// Run the original evaluator in groups of at most three. The temporary copy
// substitutes only the prototype and brief for the prototype slot.
import { spawn } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { homedir } from 'node:os'

const [dir, phase, version, ...numbers] = process.argv.slice(2)
if (
  !dir ||
  !['base', 'change'].includes(phase) ||
  !['v1', 'diagnostics', 'replay', 'replica', 'upgrade'].includes(version) ||
  (version === 'upgrade' && phase !== 'change') ||
  numbers.some((n) => !/^[1-5]$/.test(n))
) {
  throw Error('Usage: node score.mjs LAB base|change v1|diagnostics|replay|replica|upgrade [1 2 ...]')
}
const lab = resolve(dir)
const modules =
  process.env.DX_WORKER_MODULES || fileURLToPath(new URL('../../../node_modules', import.meta.url))
const files =
  version === 'upgrade'
    ? ['upgrade.mjs', 'prepare.mjs']
    : ['grade.mjs', 'browser.mjs', 'prepare.mjs', 'workspace.mjs', 'race.mjs']
for (const file of files) {
  const expected = await readFile(new URL('../../dx-01/tools/' + file, import.meta.url))
  const actual = await readFile(resolve(lab, 'evaluator/tools', file))
  if (!expected.equals(actual)) throw Error('Changed evaluator: ' + file)
}
const task = version === 'upgrade' ? 'upgrade.mjs' : 'grade.mjs'
const command = resolve(lab, 'evaluator/tools', task)
const ids = [...new Set(numbers.length ? numbers : ['1', '2', '3', '4', '5'])]
async function run(n) {
  const id = 'a' + n
  const args = version === 'upgrade' ? [lab, id] : [lab, phase, id, version]
  const child = spawn('timeout', ['-k', '8', '120', process.execPath, command, ...args], {
    env: {
      PATH: process.env.PATH,
      HOME: lab + '/home',
      LANG: 'C.UTF-8',
      TZ: 'UTC',
      DX_WORKER_MODULES: modules,
      PLAYWRIGHT_BROWSERS_PATH:
        process.env.PLAYWRIGHT_BROWSERS_PATH || resolve(homedir(), '.cache/ms-playwright'),
    },
    stdio: 'inherit',
  })
  return await new Promise((done, reject) => {
    child.on('error', reject)
    child.on('close', (code) => done(code === 0))
  })
}
for (let i = 0; i < ids.length; i += 3) {
  if ((await Promise.all(ids.slice(i, i + 3).map(run))).some((ok) => !ok)) process.exitCode = 1
}
