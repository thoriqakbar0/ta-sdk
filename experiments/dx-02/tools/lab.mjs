import { cp, mkdir, mkdtemp, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { execFileSync } from 'node:child_process'

const root = dirname(dirname(fileURLToPath(import.meta.url)))
const original = resolve(root, '../dx-01')
const sdk = resolve(root, '../..')
const lab = await mkdtemp(join(tmpdir(), 'ta-effect-'))
const evaluator = join(lab, 'evaluator')
const modules = join(sdk, 'node_modules')
for (const folder of ['builders', 'home', 'evaluator']) await mkdir(join(lab, folder))
await symlink(modules, join(lab, 'node_modules'), 'dir')
for (const name of ['tools', 'protocol', 'runtime', 'prototype']) {
  await cp(join(original, name), join(evaluator, name), { recursive: true })
}
await cp(join(root, 'protocol/worker.md'), join(evaluator, 'protocol/prototype.md'))
await cp(join(root, 'prototype'), join(evaluator, 'prototype'), { recursive: true })
await cp(join(sdk, 'src/effect.ts'), join(evaluator, 'prototype/effect.ts'))
await writeFile(
  join(evaluator, 'prototype/package.json'),
  JSON.stringify({
    name: 'ta-sdk',
    private: true,
    type: 'module',
    exports: { './effect': './effect.ts' },
  }),
)
const rounds = Array.from({ length: 5 }, (_, i) => ({ ['a' + (i + 1)]: 'prototype' }))
await writeFile(join(evaluator, 'protocol/rounds.json'), JSON.stringify(rounds))
for (const [i, round] of rounds.entries()) {
  execFileSync(process.execPath, [
    join(evaluator, 'tools/prepare.mjs'),
    Object.keys(round)[0],
    'prototype',
    String(18220 + 10 * i),
    lab,
    modules,
    modules,
  ])
}
console.log(lab)
