import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { test } from 'node:test'

test('run the SQLite quickstart commands and Tinker inputs from Markdown', t => {
  const checkout = resolve(import.meta.dirname, '../../..')
  const root = mkdtempSync(join(tmpdir(), 'ta-quickstart-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  for (const name of ['package.json', 'packages']) symlinkSync(join(checkout, name), join(root, name))
  const markdown = readFileSync(join(checkout, 'docs/quickstart.md'), 'utf8')
  const blocks = [...markdown.matchAll(/^```(.*)\n([\s\S]*?)^```$/gm)]
  assert.deepEqual(blocks.map(b => b[1]), ['sh setup', 'sh', 'ts', 'sh', 'js', 'sh', 'js'])
  assert.equal(blocks[0]![2]!.trim(), 'pnpm install --frozen-lockfile')
  let cwd = root
  const run = (command: string, input = '') => {
    const [binary, ...args] = command.split(' ')
    assert.equal(binary, 'pnpm')
    return execFileSync(binary, args, {
      cwd, input, encoding: 'utf8', env: { HOME: process.env.HOME, PATH: process.env.PATH, NO_COLOR: '1' },
    })
  }
  for (const line of blocks[1]![2]!.trim().split('\n')) {
    if (line === 'cd contacts') cwd = join(root, 'contacts')
    else run(line)
  }
  assert.equal(readFileSync(join(cwd, 'models/Contact.ts'), 'utf8'), blocks[2]![2])
  const saved = run(blocks[3]![2]!.trim(), blocks[4]![2])
  const id = saved.match(/id: '(contact_[^']+)'/)?.[1]
  assert.ok(id, saved)
  assert.equal(saved.split(id).length, 3)
  const denied = run(blocks[5]![2]!.trim(), blocks[6]![2])
  assert.match(denied, /'Maya'/)
  assert.match(denied, /AccessDenied/)
})
