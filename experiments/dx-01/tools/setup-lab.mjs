// This installs only the lockfiles frozen with the trial, outside the main checkout.
import { readFile, mkdir, writeFile, cp } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { resolve } from 'node:path'
import { execFileSync } from 'node:child_process'
const root = fileURLToPath(new URL('../', import.meta.url))
const lab = process.argv[2]
if (!lab) throw new Error('Pass an empty directory path for the lab')
await mkdir(lab, { recursive: true })
for (const dir of ['builders', 'home', 'preflight', 'worker']) await mkdir(resolve(lab, dir))
for (const [mode, dir] of [
  ['worker', 'worker'],
  ['convex', 'preflight'],
]) {
  const lock = root + 'runtime/' + mode + '-lock.json'
  const json = JSON.parse(await readFile(lock, 'utf8'))
  const dest = resolve(lab, dir)
  await writeFile(
    dest + '/package.json',
    JSON.stringify({ ...json.packages[''], private: true, type: 'module' }, null, 2) + '\n',
  )
  await cp(lock, dest + '/package-lock.json')
  execFileSync('npm', ['ci', '--no-fund', '--no-audit'], { cwd: dest, stdio: 'inherit', timeout: 160000 })
}
