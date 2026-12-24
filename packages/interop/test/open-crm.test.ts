import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { createInterface } from 'node:readline'
import { expect, it } from 'vitest'

it('opens the example CRM: its page, its first deals, and its rules', async () => {
  const { PORT: _, ...env } = process.env
  const server = spawn(process.execPath, ['example/open-crm/server.ts'], {
    cwd: `${import.meta.dirname}/..`,
    env,
    stdio: ['ignore', 'pipe', 'inherit'],
  })
  const exited = once(server, 'exit')
  try {
    const first = await createInterface({ input: server.stdout })[Symbol.asyncIterator]().next()
    const address = /http:\/\/localhost:\d+/.exec(String(first.value))?.[0]
    const run = async (person: string, operation: string, body: string) => {
      const response = await fetch(`${address}/api/${operation}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'demo-person': person },
        body,
      })
      return { status: response.status, body: (await response.json()) as any }
    }

    const page = await fetch(`${address}/`)
    expect([page.status, await page.text()]).toEqual([200, expect.stringContaining('/page.js')])
    for (const file of ['/page.js', '/client.js', '/page.css', '/people']) {
      expect((await fetch(address + file)).status).toBe(200)
    }
    expect((await fetch(`${address}/crm.ts`)).status).toBe(404)

    const listed = await run('ben', 'ListDeal', '{}')
    expect(JSON.stringify(listed.body)).toContain('Online shop for Fern Florist')
    const title = 'Menu photos for Café Rio'
    const added = await run('ben', 'CreateDeal', JSON.stringify({ title, amount: 2400 }))
    expect(added).toMatchObject({ status: 200, body: { title, stage: 'open' } })
    const win = (person: string, revision: number) =>
      run(person, 'WinDeal', JSON.stringify({ id: added.body.id, revision }))
    expect((await win('ben', 1)).status).toBe(403)
    expect(await win('ana', 1)).toMatchObject({ status: 200, body: { stage: 'won' } })
    expect((await win('ana', 1)).body.code).toBe('Conflict')
    expect((await win('ana', 2)).body.code).toBe('DealNotOpen')
    // Node still sends the refusal when it comes before the whole body was read.
    expect((await run('ana', 'ListDeal', ' '.repeat(3_000_000))).status).toBe(413)
  } finally {
    server.kill('SIGINT')
  }
  expect(await exited).toEqual([0, null])
}, 60_000)
