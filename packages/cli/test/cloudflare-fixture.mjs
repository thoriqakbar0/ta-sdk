// The real planner runs in a separate process. It can only read synthetic resources.
globalThis.fetch = async (request, init) => {
  const url = new URL(request.url ?? request)
  if (url.protocol === 'data:') return new Response()
  if (init?.method !== 'GET' || url.hostname !== 'api.cloudflare.com') {
    throw new Error('Unexpected request during preview')
  }
  if (url.pathname.endsWith('/workers/subdomain')) {
    return Response.json({ success: true, result: { subdomain: 'demo' } })
  }
  if (url.pathname.endsWith('/d1/database')) {
    return Response.json({
      success: true, errors: [], messages: [], result: [],
      result_info: { page: 1, count: 0, total_count: 0, per_page: 100, total_pages: 1 },
    })
  }
  throw new Error('Unexpected Cloudflare request ' + url.pathname)
}
