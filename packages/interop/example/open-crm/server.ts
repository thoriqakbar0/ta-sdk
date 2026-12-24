import { readFile } from 'node:fs/promises'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { Readable } from 'node:stream'
import { Api, App, people } from './crm.ts'

const { fetch, dispose } = Api.serve(App)

/** The first deals come in through the same API the page uses. */
const addFirstDeals = async () => {
  const post = async (operation: string, input: object) => {
    const response = await fetch(
      new Request(`http://localhost/api/${operation}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'demo-person': 'ana' },
        body: JSON.stringify(input),
      }),
    )
    const reply = (await response.json()) as { id: string; revision: number }
    if (!response.ok) throw new Error(`${operation} was refused: ${JSON.stringify(reply)}`)
    return reply
  }
  await post('CreateDeal', { title: 'Website for Harbor Bakery', amount: 12000 })
  await post('CreateDeal', { title: 'Booking app for Northside Clinic', amount: 28500 })
  await post('CreateDeal', { title: 'Yearly support for Oak & Pine', amount: 6400 })
  await post('CreateDeal', { title: 'Logo refresh for Tide Surf School', amount: 1800 })
  const { id, revision } = await post('CreateDeal', { title: 'Online shop for Fern Florist', amount: 9200 })
  await post('WinDeal', { id, revision })
}

const page = (file: string) => readFile(new URL(`./page/${file}`, import.meta.url))

const files: Readonly<Record<string, { type: string; read: () => Promise<Buffer> | string }>> = {
  '/': { type: 'text/html', read: () => page('index.html') },
  '/page.css': { type: 'text/css', read: () => page('page.css') },
  '/page.js': { type: 'text/javascript', read: () => page('page.js') },
  '/people': { type: 'application/json', read: () => JSON.stringify(people) },
}

/** Node's request as a web `Request`, which is what `fetch` takes. */
const toRequest = (request: IncomingMessage) => {
  const headers = new Headers()
  for (const [name, values] of Object.entries(request.headersDistinct)) {
    for (const value of values ?? []) headers.append(name, value)
  }
  const { method = 'GET', url = '/' } = request
  const hasBody = method !== 'GET' && method !== 'HEAD'
  return new Request(new URL(`http://localhost${url}`), {
    method,
    headers,
    ...(hasBody ? { body: Readable.toWeb(request) as ReadableStream, duplex: 'half' } : {}),
  })
}

const answer = async (request: IncomingMessage, response: ServerResponse) => {
  const path = request.url ?? '/'
  if (path.startsWith('/api/')) {
    const reply = await fetch(toRequest(request))
    response.writeHead(reply.status, Object.fromEntries(reply.headers))
    response.end(await reply.text())
    return
  }
  const file = Object.hasOwn(files, path) ? files[path] : undefined
  if (!file) {
    response.writeHead(404, { 'content-type': 'text/plain' }).end('There is no such page.')
    return
  }
  const content = await file.read()
  response.writeHead(200, { 'content-type': `${file.type}; charset=utf-8` }).end(content)
}

await addFirstDeals()

const server = createServer((request, response) => {
  answer(request, response).catch((cause: unknown) => {
    console.error(cause)
    if (!response.headersSent) response.writeHead(500)
    response.end()
  })
})
// Without PORT, the system picks a free one.
server.listen(Number(process.env['PORT'] ?? 0), '127.0.0.1', () => {
  const { port } = server.address() as AddressInfo
  console.log(`The CRM is open at http://localhost:${port}`)
  console.log('Press Ctrl+C to stop it. Its deals are forgotten then.')
})

process.once('SIGINT', () => {
  server.close(() => void dispose())
  server.closeAllConnections()
})
