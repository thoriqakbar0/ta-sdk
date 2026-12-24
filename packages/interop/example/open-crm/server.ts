import { readFile } from 'node:fs/promises'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { stripTypeScriptTypes } from 'node:module'
import type { AddressInfo } from 'node:net'
import { PassThrough, Readable } from 'node:stream'
import { client } from '@ta-sdk/interop/client'
import { Api, App, Auth } from './crm.ts'

const { fetch, dispose } = Api.serve(App)

/** Two people to try the app as. Ana owns the workspace, and Ben is a member of it. */
const people = [
  { name: 'Ana', email: 'ana@example.com', password: 'ana-demo-only' },
  { name: 'Ben', email: 'ben@example.com', password: 'ben-demo-only' },
] as const

/** Fills the demo through the same two APIs the page uses, without a network between. */
const addDemo = async () => {
  await Auth.createTables()
  let cookie = ''
  const account = client<typeof Auth>('http://localhost:1/api/auth', {
    fetch: async (request) => {
      const reply = await Auth.fetch(request)
      cookie = reply.headers.getSetCookie().map((one) => one.split(';')[0]).join('; ')
      return reply
    },
  })
  const [ana, ben] = people
  const { person } = await account.SignUp(ben)
  const { workspace } = await account.SignUp(ana)
  await Auth.addMember({ personId: person.id, workspaceId: workspace.id, role: 'member' })

  const crm = client<typeof Api>('http://localhost/api', {
    fetch,
    headers: () => ({ cookie, host: 'localhost:1' }),
  })
  await crm.CreateDeal({ title: 'Website for Harbor Bakery', amount: 12000 })
  await crm.CreateDeal({ title: 'Booking app for Northside Clinic', amount: 28500 })
  await crm.CreateDeal({ title: 'Yearly support for Oak & Pine', amount: 6400 })
  await crm.CreateDeal({ title: 'Logo refresh for Tide Surf School', amount: 1800 })
  const { id, revision } = await crm.CreateDeal({ title: 'Online shop for Fern Florist', amount: 9200 })
  await crm.WinDeal({ id, revision })
}

const page = (file: string) => readFile(new URL(`./page/${file}`, import.meta.url))
/** Browsers do not read TypeScript, so its types are taken out. A real app uses its bundler. */
const script = async (file: URL) => stripTypeScriptTypes(await readFile(file, 'utf8'))

const clientFile = new URL(import.meta.resolve('@ta-sdk/interop/client'))

const files: Readonly<Record<string, { type: string; read: () => Promise<Buffer | string> | string }>> = {
  '/': { type: 'text/html', read: () => page('index.html') },
  '/page.css': { type: 'text/css', read: () => page('page.css') },
  '/page.js': { type: 'text/javascript', read: () => script(new URL('./page/page.ts', import.meta.url)) },
  '/client.js': { type: 'text/javascript', read: () => script(clientFile) },
  '/demo-people': { type: 'application/json', read: () => JSON.stringify(people) },
}

/** Node's request as a web `Request`, which is what `fetch` takes. */
const toRequest = (request: IncomingMessage) => {
  const headers = new Headers()
  for (const [name, values] of Object.entries(request.headersDistinct)) {
    for (const value of values ?? []) headers.append(name, value)
  }
  const { method = 'GET', url = '/' } = request
  const { host = 'localhost' } = request.headers
  const hasBody = method !== 'GET' && method !== 'HEAD'
  return new Request(new URL(url, `http://${host}`), {
    method,
    headers,
    // Through a pipe, so that a body refused halfway does not close the connection before the refusal is sent.
    ...(hasBody ? { body: Readable.toWeb(request.pipe(new PassThrough())) as ReadableStream, duplex: 'half' } : {}),
  })
}

const answer = async (request: IncomingMessage, response: ServerResponse) => {
  const path = request.url ?? '/'
  if (path.startsWith('/api/')) {
    const isAuth = path.startsWith('/api/auth/')
    const reply = await (isAuth ? Auth.fetch : fetch)(toRequest(request))
    // Lets the rest of a refused body pass, unread.
    request.unpipe().resume()
    // As a map, so that several cookies stay several headers.
    response.setHeaders(reply.headers)
    response.writeHead(reply.status)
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

await addDemo()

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
