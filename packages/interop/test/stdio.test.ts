import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { readFileSync } from 'node:fs'
import { createInterface } from 'node:readline'
import { expect, it } from 'vitest'

it('keeps the documented MCP server in sync with its test fixture', () => {
  const read = (file: string) => readFileSync(`${import.meta.dirname}/../${file}`, 'utf8')
  expect(read('../rpc/README.md')).toContain(read('test/contact-tools.ts'))
})

const connect = async (file: string) => {
  const server = spawn(process.execPath, [file], {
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
  const close = async () => {
    server.stdin.end()
    expect(await exited).toEqual([0, null])
  }
  return { names: tools.map(({ name }: { name: string }) => name), call, ask, close }
}

it('registers only inspection on the developer server', async () => {
  const { names, call, ask, close } = await connect('test/inspection-server.ts')
  try {
    expect(names).toEqual(['InspectModel'])
    const result = await call('InspectModel', { model: 'Page' })
    expect(result.operations.map((op: { name: string }) => op.name))
      .toEqual(['FindPage', 'RenamePage', 'SavePage'])
    expect(await ask('tools/call', { name: 'SavePage', arguments: {} })).toBeUndefined()
  } finally {
    await close()
  }
}, 30_000)

it('serves application tools as a separate process, and stops when the client leaves', async () => {
  const { names, call, close } = await connect('test/contact-tools.ts')
  expect(names).toEqual([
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
  await close()
}, 30_000)
