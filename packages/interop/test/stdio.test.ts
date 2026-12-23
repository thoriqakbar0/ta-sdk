import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { readFileSync } from 'node:fs'
import { createInterface } from 'node:readline'
import { expect, it } from 'vitest'

it('shows the example that runs in the README', () => {
  const read = (file: string) => readFileSync(`${import.meta.dirname}/../${file}`, 'utf8')
  expect(read('README.md')).toContain(read('example/crm.ts'))
})

it('serves the example as its own process, and stops when the client leaves', async () => {
  const server = spawn(process.execPath, ['example/crm.ts'], {
    cwd: `${import.meta.dirname}/..`,
    env: { ...process.env, CRM_TOKEN: 'sales-agent' },
    stdio: ['pipe', 'pipe', 'inherit'],
  })
  const exited = once(server, 'exit')
  const lines = createInterface({ input: server.stdout })[Symbol.asyncIterator]()
  const send = (message: object) =>
    server.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', ...message })}\n`)
  let id = 0
  const ask = async (method: string, params: object) => {
    send({ id: ++id, method, params })
    const reply = JSON.parse((await lines.next()).value ?? '{}')
    expect(reply.id).toBe(id)
    return reply.result
  }
  const call = async (name: string, input: object) =>
    (await ask('tools/call', { name, arguments: input })).structuredContent

  await ask('initialize', {
    protocolVersion: '2025-11-25',
    capabilities: {},
    clientInfo: { name: 'test', version: '1' },
  })
  send({ method: 'notifications/initialized' })
  const { tools } = await ask('tools/list', {})
  expect(tools.map(({ name }: { name: string }) => name)).toEqual([
    'CreateContact',
    'FindContact',
    'ListContact',
    'RenameContact',
    'ArchiveContact',
  ])
  const made = await call('CreateContact', { name: 'Sam', email: 'sam@example.com' })
  expect(made).toMatchObject({ name: 'Sam', revision: 1, archived: false })
  // The example gives this token no grant to archive.
  expect(await call('ArchiveContact', { id: made.id, revision: 1 })).toMatchObject({
    code: 'AccessDenied',
  })
  server.stdin.end()
  expect(await exited).toEqual([0, null])
}, 30_000)
