import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

const cli = join(import.meta.dirname, '../src/ta.ts')

test('the starter and Tinker share persistent SQLite rows and local permissions', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'ta-starter-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const cwd = join(root, 'contacts')
  const run = (args: string[], input = '', directory = cwd, success = true) => {
    const { stdout, stderr, status, error } = spawnSync(process.execPath, args, {
      cwd: directory, input, encoding: 'utf8', timeout: 30_000,
    })
    if (error) throw error
    assert.equal(status, success ? 0 : 1, stdout + stderr)
    return stdout + stderr
  }
  const shell = (input: string) => run([cli, 'tinker'], input + '\n')
  const script = (source: string) => run(['--input-type=module', '-e', `
    import assert from 'node:assert/strict'
    import { open } from './ta.local.ts'
    import { Contact } from './models/Contact.ts'
    const app = await open()
    try { ${source} } finally { await app.close() }
  `])

  run([cli, 'new', 'contacts'], '', root)
  assert.match(run([cli, 'new', 'contacts'], '', root, false), /EEXIST/)
  run([cli, 'make:model', 'Contact'])
  assert.match(run([cli, 'make:model', 'Contact'], '', cwd, false), /EEXIST/)

  const created = shell("await Contact.create({ name: 'Maya' })\nawait Contact.list()")
  assert.match(created, /Local editor.*workspace local.*local.sqlite/)
  const id = created.match(/id: '([^']+)'/)?.[1]
  assert.ok(id, created)
  assert.equal(created.split(id).length, 3, created)
  const denied = shell('await Contact.delete((await Contact.list())[0])')
  assert.match(denied, /AccessDenied/)
  script(`
    const [row] = await app.run(Contact.list())
    await assert.rejects(app.run(Contact.delete(row)), { _tag: 'AccessDenied' })
  `)
  assert.ok(shell('await Contact.list()').includes(id))

  const config = join(cwd, 'ta.local.ts')
  const initial = readFileSync(config, 'utf8')
  writeFileSync(config, initial.replace("'ListContact'", ''))
  assert.match(shell('await Contact.list()'), /AccessDenied/)
  script("await assert.rejects(app.run(Contact.list()), { _tag: 'AccessDenied' })")
  writeFileSync(config, initial.replace("'local'", "'other'"))
  assert.match(shell('await Contact.list()'), /\[\]/)
  assert.match(script('console.log(await app.run(Contact.list()))'), /\[\]/)
  writeFileSync(config, initial)

  const model = join(cwd, 'models/Contact.ts')
  const source = readFileSync(model, 'utf8')
  writeFileSync(model, source.replace('name:', 'title:'))
  assert.match(run([cli, 'tinker'], '', cwd, false), /schema differs/)
  writeFileSync(model, source)
  const reopened = shell('await Contact.list()')
  assert.ok(reopened.includes(id))
  assert.match(reopened, /Maya/)
  writeFileSync(join(cwd, 'auth.ts'), '')
  assert.match(run([cli, 'tinker'], '', cwd, false), /without authentication/)
})
