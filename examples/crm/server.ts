import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { PassThrough, Readable } from 'node:stream'
import react from '@vitejs/plugin-react'
import { createServer as createVite } from 'vite'
import { Api, App, Auth } from './crm.ts'
import { addDemo, people } from './demo.ts'

const { fetch, dispose } = Api.serve(App)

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

const answerApi = async (request: IncomingMessage, response: ServerResponse) => {
  const isAuth = request.url?.startsWith('/api/auth/')
  const reply = await (isAuth ? Auth.fetch : fetch)(toRequest(request))
  // Lets the rest of a refused body pass, unread.
  request.unpipe().resume()
  // As a map, so that several cookies stay several headers.
  response.setHeaders(reply.headers)
  response.writeHead(reply.status)
  response.end(await reply.text())
}

const facts: Readonly<Record<string, unknown>> = {
  // Everybody gets the outline, because anybody may sign up here and see the same. It names
  // what the API offers, never a record or a private field. An app that is not open to all
  // would ask who is calling first.
  '/outline': Api.outline,
  '/demo-people': people,
}

const answer = async (request: IncomingMessage, response: ServerResponse) => {
  const path = request.url ?? '/'
  if (path.startsWith('/api/')) return answerApi(request, response)
  if (Object.hasOwn(facts, path)) {
    response.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(facts[path]))
    return
  }
  vite.middlewares(request, response)
}

const server = createServer((request, response) => {
  answer(request, response).catch((cause: unknown) => {
    console.error(cause)
    if (!response.headersSent) response.writeHead(500)
    response.end()
  })
})

// Vite serves the page from its source, so there is nothing to build, and an edit shows at once.
// A real app runs `vite build` and serves the files that gives.
const here = import.meta.dirname
const vite = await createVite({
  configFile: false,
  root: `${here}/page`,
  logLevel: 'warn',
  plugins: [react()],
  resolve: { dedupe: ['react', 'react-dom'] },
  optimizeDeps: { include: ['react', 'react-dom/client', 'react/jsx-dev-runtime'] },
  server: {
    middlewareMode: true,
    hmr: { server },
    // The page and the packages it imports. The server's own files stay on the server.
    fs: {
      allow: ['page', 'node_modules', '../../packages', '../../node_modules'].map(
        (folder) => `${here}/${folder}`,
      ),
    },
  },
})

await addDemo(fetch)

// Without PORT, the system picks a free one.
server.listen(Number(process.env['PORT'] ?? 0), '127.0.0.1', () => {
  const { port } = server.address() as AddressInfo
  console.log(`The CRM is open at http://localhost:${port}`)
  console.log('Press Ctrl+C to stop it. Its records are forgotten then.')
})

process.once('SIGINT', () => {
  server.close(() => void dispose())
  void vite.close()
  server.closeAllConnections()
})
