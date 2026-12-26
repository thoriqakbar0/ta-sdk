import { readFileSync } from 'node:fs'
import './cloudflare-fixture.mjs'

const fallback = globalThis.fetch
const id = '11111111-1111-1111-1111-111111111111'
const data = JSON.parse(readFileSync(process.env.D1_SIMULATION, 'utf8'))
globalThis.fetch = async (request, init) => {
  const url = new URL(request.url ?? request)
  if (url.hostname !== 'api.cloudflare.com') return fallback(request, init)
  if (url.pathname.endsWith('/d1/database') && init.method === 'GET') {
    return Response.json({ success: true, result: [{ name: 'crm-staging', uuid: id }],
      result_info: { page: 1, total_pages: 1, count: 1, total_count: 1, per_page: 100 } })
  }
  if (url.pathname.endsWith('/' + id + '/query') && init.method === 'POST') {
    const { sql } = JSON.parse(init.body)
    if (!/^SELECT [^;]+$/.test(sql.replaceAll('\n', ' '))) throw new Error('Expected one read')
    const results = sql.includes('FROM sqlite_schema') ? data.schema : data.rows
    if (!results) return new Response('', { status: 403 })
    return Response.json({ success: true, result: [{ success: true, results }] })
  }
  return fallback(request, init)
}
