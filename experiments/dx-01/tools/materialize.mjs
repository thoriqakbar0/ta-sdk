// Reconstruct a submission in an empty lab directory and create fresh disposable fixture keys.
import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { randomBytes, createHash } from 'node:crypto'
const root = fileURLToPath(new URL('../', import.meta.url))
const [lab, phase, id] = process.argv.slice(2)
if (!lab || !['base', 'change'].includes(phase) || !/^[abc][1-5]$/.test(id))
  throw Error('Pass lab base|change trial-id')
const dir = resolve(lab, 'snapshots', phase, id)
const { source, ...receipt } = JSON.parse(
  await readFile(root + 'evidence/submissions/' + phase + '/' + id + '.json', 'utf8'),
)
const keys = Array.from({ length: receipt.redactions }, () => randomBytes(32).toString('hex'))
await mkdir(dirname(dir), { recursive: true })
await mkdir(dir)
const files = {}
for (const [file, text] of Object.entries(source)) {
  const path = resolve(dir, file)
  if (!path.startsWith(dir + '/')) throw Error('Unexpected path')
  await mkdir(dirname(path), { recursive: true })
  const cleaned = text.replace(/__LOCAL_FIXTURE_(\d+)__/g, (_, n) => keys[Number(n) - 1])
  files[file] = createHash('sha256').update(cleaned).digest('hex')
  await writeFile(path, cleaned, { flag: 'wx', mode: 0o600 })
}
await writeFile(dir + '/receipt.json', JSON.stringify({ ...receipt, files }, null, 2) + '\n')
