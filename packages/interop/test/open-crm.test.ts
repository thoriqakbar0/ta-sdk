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
    /** Runs one operation with a session's cookie. A new session's cookie comes back. */
    const run = async (cookie: string, operation: string, body: string) => {
      const response = await fetch(`${address}/api/${operation}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: String(address), cookie },
        body,
      })
      const cookies = response.headers.getSetCookie().map((one) => one.split(';')[0])
      return { status: response.status, body: (await response.json()) as any, cookie: cookies.join('; ') }
    }

    const page = await fetch(`${address}/`)
    expect([page.status, await page.text()]).toEqual([200, expect.stringContaining('/page.js')])
    for (const file of ['/page.js', '/client.js', '/page.css', '/demo-people']) {
      expect((await fetch(address + file)).status).toBe(200)
    }
    expect((await fetch(`${address}/crm.ts`)).status).toBe(404)

    const people = (await (await fetch(`${address}/demo-people`)).json()) as Array<{ name: string }>
    const enter = async (name: string) => {
      const { email, password } = people.find((one) => one.name === name) as any
      return (await run('', 'auth/LogIn', JSON.stringify({ email, password }))).cookie
    }
    expect((await run('', 'ListDeal', '{}')).status).toBe(403)
    const [ana, ben] = [await enter('Ana'), await enter('Ben')]
    const listed = await run(ben, 'ListDeal', '{}')
    expect(JSON.stringify(listed.body)).toContain('Online shop for Fern Florist')
    const title = 'Menu photos for Café Rio'
    const added = await run(ben, 'CreateDeal', JSON.stringify({ title, amount: 2400 }))
    expect(added).toMatchObject({ status: 200, body: { title, stage: 'open' } })
    const win = (cookie: string, revision: number) =>
      run(cookie, 'WinDeal', JSON.stringify({ id: added.body.id, revision }))
    expect((await win(ben, 1)).status).toBe(403)
    expect(await win(ana, 1)).toMatchObject({ status: 200, body: { stage: 'won' } })
    expect((await win(ana, 1)).body.code).toBe('Conflict')
    expect((await win(ana, 2)).body.code).toBe('DealNotOpen')
    // Node still sends the refusal when it comes before the whole body was read.
    expect((await run(ana, 'ListDeal', ' '.repeat(3_000_000))).status).toBe(413)

    // Somebody new gets a workspace of their own, and sees nothing of Ana's.
    const zoe = { name: 'Zoe', email: 'zoe@example.com', password: 'zoe-has-a-password' }
    const signed = await run('', 'auth/SignUp', JSON.stringify(zoe))
    expect(signed.body.workspace.name).toBe("Zoe's workspace")
    expect((await run(signed.cookie, 'ListDeal', '{}')).body.items).toEqual([])
    const theirs = JSON.stringify({ id: added.body.id, revision: 2 })
    expect((await run(signed.cookie, 'WinDeal', theirs)).body.code).toBe('NotFound')
    await run(signed.cookie, 'auth/LogOut', '{}')
    expect((await run(signed.cookie, 'ListDeal', '{}')).status).toBe(403)
  } finally {
    server.kill('SIGINT')
  }
  expect(await exited).toEqual([0, null])
}, 60_000)
