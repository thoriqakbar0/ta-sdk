// Type-check actual frozen code, separately from the behavioral score.
// Keep diagnostics in the private lab. Only diagnostic codes go to the ledger.
import { mkdir, readFile, writeFile, cp, symlink, mkdtemp } from 'node:fs/promises'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const [dir, phase] = process.argv.slice(2)
if (!dir || !['base', 'change'].includes(phase)) throw Error('Usage: node audit.mjs LAB base|change')
const lab = resolve(dir)
const modules =
  process.env.DX_WORKER_MODULES || fileURLToPath(new URL('../../../node_modules', import.meta.url))
const prep = await mkdtemp(lab + '/types-')
await symlink(modules, prep + '/node_modules', 'dir')
const rows = {}
for (let n = 1; n <= 5; n++) {
  const id = 'a' + n
  const src = lab + '/snapshots/' + phase + '/' + id
  const dest = prep + '/' + id
  const receipt = JSON.parse(await readFile(src + '/receipt.json'))
  await mkdir(dest)
  await cp(lab + '/evaluator/prototype', dest + '/ta-sdk', { recursive: true })
  const files = Object.keys(receipt.files)
  let code = ''
  for (const f of files) {
    if (!resolve(dest, f).startsWith(dest + '/')) throw Error('Invalid file path')
    const contents = await readFile(src + '/' + f)
    if (createHash('sha256').update(contents).digest('hex') !== receipt.files[f])
      throw Error('Source hash mismatch')
    await cp(src + '/' + f, dest + '/' + f)
    if (f === 'worker.ts') code = contents.toString()
  }
  rows[id] = {
    worker: files.includes('worker.ts'),
    stack: files.includes('alchemy.run.ts'),
    adapter: code.includes('ta-sdk/index') && /createApp\s*\(/.test(code),
    effect: /\bEffect\.(gen|fn|tryPromise|flatMap|map|succeed|all)/.test(code),
    httpApi: /HttpApiBuilder\.group/.test(code),
    drizzle: /drizzle-orm|\bdb\.(select|insert|execute|run|all|update|get)\(/.test(code),
    tenantScope: /\btenantScope\s*\(/.test(code),
    unknownSuccess: /success\s*:\s*Schema\.(Unknown|Any)\b/.test(code),
    explicitAny: /\bas\s+any\b|:\s*any\b/.test(code),
    suppressed: /@ts-(nocheck|ignore|expect-error)/.test(code),
    bytes: Buffer.byteLength(code),
    stackErrors: [],
    workerErrors: [],
  }
}
for (const [target, entry] of [
  ['stack', 'alchemy.run.ts'],
  ['worker', 'worker.ts'],
]) {
  const inputs = Object.keys(rows)
    .filter((id) => rows[id][target])
    .map((id) => id + '/' + entry)
  if (!inputs.length) continue
  const result = spawnSync(
    process.execPath,
    [
      modules + '/typescript/bin/tsc',
      '--ignoreConfig',
      '--noEmit',
      '--target',
      'es2023',
      '--module',
      'esnext',
      '--moduleResolution',
      'bundler',
      '--types',
      'node,@cloudflare/workers-types',
      '--strict',
      '--skipLibCheck',
      '--allowImportingTsExtensions',
      '--pretty',
      'false',
      ...inputs,
    ],
    { cwd: prep, encoding: 'utf8', timeout: 120000 },
  )
  if (result.error) throw result.error
  const diag = result.stdout + '\n' + result.stderr
  await writeFile(prep + '/' + target + '.log', diag, { mode: 0o600 })
  const errors = diag.split('\n').filter((line) => line.includes('error TS'))
  if (result.status && !errors.length) throw Error('Type check did not produce diagnostics')
  for (const line of errors) {
    const m = line.match(/^([a][1-5])\/.*error (TS\d+)/)
    if (!m) throw Error('Unattributed type error. Inspect ' + prep)
    rows[m[1]][target + 'Errors'].push(m[2])
  }
}
await mkdir(lab + '/audit', { recursive: true })
await writeFile(lab + '/audit/' + phase + '.json', JSON.stringify(rows, null, 2) + '\n', { flag: 'wx' })
console.log('Diagnostics', prep)
for (const [id, row] of Object.entries(rows))
  console.log(id, phase, 'worker errors', row.workerErrors.length, 'stack errors', row.stackErrors.length)
