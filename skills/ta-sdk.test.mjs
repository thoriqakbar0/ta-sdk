// Verify the skill's generator in an isolated copy of the private source package.
import assert from 'node:assert/strict'
import { execFile, spawn } from 'node:child_process'
import { once } from 'node:events'
import { cp, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

const repo = fileURLToPath(new URL('../', import.meta.url))
const script = process.env.TA_SDK_SKILL_DIR
  ? join(process.env.TA_SDK_SKILL_DIR, 'scripts/new-app.mjs')
  : join(repo, 'skills/ta-sdk/scripts/new-app.mjs')

test(
  'the ta-sdk skill creates a runnable app and preserves existing files',
  { timeout: 150_000 },
  async (t) => {
    const cwd = await mkdtemp(join(tmpdir(), 'ta-skill-'))
    t.after(() => rm(cwd, { recursive: true, force: true }))
    await symlink(join(repo, 'node_modules'), join(cwd, 'node_modules'), 'dir')
    await mkdir(join(cwd, 'examples'))
    for (const name of ['package.json', 'tsconfig.json', 'src', 'examples/effect-contacts']) {
      await cp(join(repo, name), join(cwd, name), { recursive: true })
    }
    const node = (...args) => promisify(execFile)(process.execPath, args, { cwd, timeout: 110_000 })
    const app = 'examples/team-inbox'
    const { stdout } = await node(script, 'team-inbox')
    const { stack, verify, dev } = JSON.parse(stdout)
    assert.equal(stack, 'app-team-inbox')
    assert.equal(verify, 'npm run typecheck && node --test examples/team-inbox/*.test.mjs')
    assert.equal(dev, 'node examples/team-inbox/dev.mjs')
    assert.match(await readFile(join(cwd, app, 'alchemy.run.ts'), 'utf8'), /'app-team-inbox'/)
    const sentinel = join(cwd, app, 'local.txt')
    await writeFile(sentinel, 'user data')
    await assert.rejects(node(script, 'team-inbox'), /EEXIST/)
    assert.equal(await readFile(sentinel, 'utf8'), 'user data')
    for (const slug of ['../outside', 'bad name', 'nested/app', ''])
      await assert.rejects(node(script, slug), /Usage/)
    await node('node_modules/typescript/bin/tsc', '--noEmit')
    await node('--test', app + '/stack.test.mjs', app + '/app.test.mjs')

    const child = spawn(process.execPath, [app + '/dev.mjs'], {
      cwd,
      timeout: 30_000,
      stdio: ['pipe', 'pipe', 'inherit'],
    })
    const exited = once(child, 'exit')
    const lines = createInterface({ input: child.stdout })
    try {
      const [origin] = await Promise.race([
        once(lines, 'line'),
        exited.then(() => {
          throw Error('dev exited early')
        }),
      ])
      assert.equal(new URL(origin).hostname, '127.0.0.1')
      const page = await fetch(origin)
      assert.equal(page.status, 200)
      assert.match(await page.text(), /Sign in to Contacts/)
      assert.equal((await fetch(origin + '/api/me')).status, 401)
      child.stdin.end('\n')
      assert.deepEqual(await exited, [0, null])
      await assert.rejects(
        fetch(origin, { signal: AbortSignal.timeout(1500) }),
        (e) => e.cause?.code === 'ECONNREFUSED',
      )
    } finally {
      lines.close()
      if (child.exitCode === null && child.signalCode === null) child.kill()
      await exited
    }
  },
)
