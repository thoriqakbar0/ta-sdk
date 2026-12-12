import { readFile, readdir, writeFile, mkdir, cp, mkdtemp, symlink } from 'node:fs/promises'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { resolve } from 'node:path'

const root = fileURLToPath(new URL('../', import.meta.url))
const [lab, phase = 'base'] = process.argv.slice(2)
const results = resolve(lab, 'audit', phase)
await mkdir(results, { recursive: true })
const work = await mkdtemp(lab + '/types-')
const modules = process.env.DX_WORKER_MODULES || resolve(root, '../../node_modules')
await symlink(modules, work + '/node_modules', 'dir')
const reports = {}
const entries = []
for (const id of (await readdir(lab + '/snapshots/' + phase)).sort()) {
  const src = lab + '/snapshots/' + phase + '/' + id,
    dir = work + '/' + id
  let meta
  try {
    meta = JSON.parse(await readFile(src + '/receipt.json'))
  } catch {
    continue
  }
  const files = Object.keys(meta.files)
  let code = ''
  for (const f of files.filter((f) => /\.[cm]?[tj]sx?$/.test(f) && !/(test|verify|smoke)/.test(f)))
    code += '\n' + (await readFile(src + '/' + f, 'utf8'))
  reports[id] = {
    arm: meta.arm,
    authLibrary: /better-auth|createApp\s*\(/.test(code),
    drizzle:
      meta.arm !== 'convex' &&
      (/drizzle-orm/.test(code) ||
        (meta.arm === 'prototype' && /\bdb\.(select|insert|execute|run|all|update|get)\(/.test(code))),
    convexFunctions: /from\s*["']convex\/server|from\s*["'].+_generated\/server/.test(code),
    prototype: /ta-sdk\/index/.test(code),
    codeBytes: Buffer.byteLength(code),
    declared: files.includes('alchemy.run.ts'),
    stackErrors: [],
  }
  if (meta.arm === 'convex' || !reports[id].declared) continue
  await mkdir(dir)
  await cp(src, dir, { recursive: true })
  if (meta.arm === 'prototype') await cp(root + 'prototype', dir + '/ta-sdk', { recursive: true })
  entries.push(id + '/alchemy.run.ts')
}
if (entries.length) {
  const flags = [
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
    '--ignoreConfig',
  ]
  const tsc = spawnSync(process.execPath, [modules + '/typescript/bin/tsc', ...flags, ...entries], {
    cwd: work,
    encoding: 'utf8',
    timeout: 60000,
  })
  if (tsc.error) throw tsc.error
  const errors = tsc.stdout.split('\n').filter((line) => line.includes('error TS'))
  if (tsc.status && !errors.length) throw Error('Type check exited without a diagnostic')
  for (const line of errors) {
    const match = line.match(/^([abc]\d)\/.*error (TS\d+)/)
    if (!match) throw new Error('Unexpected compiler diagnostic ' + line.slice(0, 65))
    reports[match[1]].stackErrors.push(match[2])
  }
  await writeFile(work + '/diagnostics.txt', tsc.stdout)
}
await writeFile(results + '/report.json', JSON.stringify(reports, null, 2) + '\n')
console.log(work)
for (const [id, row] of Object.entries(reports))
  console.log(id, row.arm, row.declared, row.stackErrors.join(',') || '-', row.codeBytes)
