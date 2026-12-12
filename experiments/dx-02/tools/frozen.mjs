import { execFileSync } from 'node:child_process'
import { copyFileSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'

const root = fileURLToPath(new URL('../', import.meta.url))

export function frozenLab() {
  // Check every archived source and the frozen protocol before materializing code.
  execFileSync('python3', ['-B', join(root, 'tools/results.py')])
  const lab = execFileSync(process.execPath, [join(root, 'tools/lab.mjs')], { encoding: 'utf8' }).trim()
  // The original setup takes its adapter from the checkout. Pin the replay to
  // the captured bytes so later SDK development cannot change the experiment.
  const archive = join(root, 'evidence/adapter/effect.ts')
  const targets = [
    'evaluator/prototype',
    ...['a1', 'a2', 'a3', 'a4', 'a5'].map((id) => 'builders/' + id + '/ta-sdk'),
  ]
  for (const folder of targets) {
    const path = join(lab, folder, 'effect.ts')
    if (!readFileSync(path).equals(readFileSync(archive))) copyFileSync(archive, path)
  }
  return lab
}
