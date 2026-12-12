// Run from a ta-sdk checkout. Copy a small tested app without its dependencies or local state.
import { mkdir, readFile, realpath, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

const [slug, ...extra] = process.argv.slice(2)
if (!slug || extra.length || slug.length > 48 || !/^[a-z][a-z0-9]*(-[a-z0-9]+)*$/.test(slug)) {
  throw Error('Usage: node new-app.mjs <lowercase-app-name>')
}
const root = await realpath('.')
const pkg = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'))
if (pkg.name !== 'ta-sdk' || !pkg.exports?.['./testing'] || !pkg.exports?.['./effect']) {
  throw Error('Run from the ta-sdk repository root with both workspace exports available.')
}
const examples = join(root, 'examples')
if (await realpath(examples) !== examples) throw Error('Expected a local examples directory.')
const source = join(examples, 'effect-contacts')
const dest = join(examples, slug)
const files = [
  'alchemy.run.ts', 'api.ts', 'worker.ts', 'page.ts', 'dev.mjs', 'contract.types.ts',
  'app.test.mjs', 'stack.test.mjs', 'migrations/0000_auth.sql', 'migrations/0001_workspace.sql',
]
const data = new Map()
for (const file of files) {
  const path = join(source, file)
  if (await realpath(path) !== path) throw Error('Refusing to copy a symlink from the reference app.')
  data.set(file, await readFile(path, 'utf8'))
}
const stack = data.get('alchemy.run.ts')
if (!stack.includes("'EffectContacts'")) throw Error('Check the reference stack name before copying.')
data.set('alchemy.run.ts', stack.replace("'EffectContacts'", "'app-" + slug + "'"))
// Exclusive creation prevents overwriting an existing app, including an empty directory.
await mkdir(dest)
await mkdir(join(dest, 'migrations'))
for (const [file, text] of data) await writeFile(join(dest, file), text, { flag: 'wx' })
console.log(JSON.stringify({
  app: 'examples/' + slug,
  stack: 'app-' + slug,
  verify: 'npm run typecheck && node --test examples/' + slug + '/*.test.mjs',
  dev: 'node examples/' + slug + '/dev.mjs',
}, null, 2))
