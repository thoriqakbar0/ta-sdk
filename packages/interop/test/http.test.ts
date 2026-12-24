import { AccessEvidence, error, type ExposedOperation } from '@ta-sdk/core'
import { createTables, expose, integer, model, models, oneOf, text } from '@ta-sdk/db'
import { SQLite } from '@ta-sdk/db/sqlite'
import { api } from '@ta-sdk/interop/http'
import * as Context from 'effect/Context'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import * as Logger from 'effect/Logger'
import * as Schema from 'effect/Schema'
import { afterEach, describe, expect, it } from 'vitest'

const DealNotOpen = error('DealNotOpen', {
  message: 'This deal is already closed.',
  next: 'Leave it as it is.',
  fields: { by: Schema.String },
})
const RiskTooHigh = error('RiskTooHigh', { fields: { score: Schema.String } })

const Deal = model('Deal', {
  title: text.min(2).editable(),
  amount: integer.min(0).editable(),
  stage: oneOf('open', 'won').default('open').readonly(),
  riskScore: text.default('risk-default'),
}).actions({
  win: {
    errors: [DealNotOpen],
    *run(deal) {
      if (deal.stage !== 'open') return yield* DealNotOpen({ by: 'secret-admin' })
      return { stage: 'won' }
    },
  },
  score: { errors: [RiskTooHigh], run: () => RiskTooHigh({ score: 'risk-high' }) },
  crash: { run: () => Effect.die(new Error('risk-crash')) },
})

const Api = api('Crm', [expose(Deal, ['create', 'find', 'list', 'win', 'score', 'crash'])])

const website = { title: 'New website', amount: 5000 }

const running: Array<() => Promise<void>> = []
afterEach(async () => {
  await Promise.all(running.splice(0).map((stop) => stop()))
})

/** A running app with its own empty database, and the log it writes. */
const start = () => {
  const all = ['Create', 'Find', 'List', 'Win', 'Score', 'Crash'].map((verb) => `${verb}Deal`)
  const grants = new Map([
    ['Bearer ana', new Set(all)],
    ['Bearer eve', new Set(['ListDeal'])],
  ])
  const evidence = Layer.succeed(AccessEvidence, {
    resolve: ({ authorization = '' }) => {
      const held = grants.get(authorization)
      return Effect.succeed(held && { actor: { id: authorization, scope: 'studio' }, grants: held })
    },
  })
  const log: Array<string> = []
  const App = models('Crm', [Deal]).pipe(
    Layer.provide(evidence),
    Layer.provideMerge(Layer.effectDiscard(createTables([Deal]))),
    Layer.provide(SQLite.layer({ filename: ':memory:' })),
    Layer.provideMerge(
      Logger.layer([
        Logger.make(({ logLevel, message, cause }) => {
          log.push([logLevel, ...[message].flat(), String(cause)].join(' '))
        }),
      ]),
    ),
  )
  const { fetch, dispose } = Api.serve(App)
  running.push(dispose)

  const send = async (path: string, init: RequestInit) => {
    const response = await fetch(new Request(`https://crm.example${path}`, init))
    expect(response.headers.get('content-type')).toBe('application/json')
    return { status: response.status, headers: response.headers, body: (await response.json()) as any }
  }
  const post = async (path: string, input: unknown, token = 'ana') => {
    const { status, body } = await send(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify(input),
    })
    return { status, body }
  }
  return { grants, log, send, post }
}

const denied = {
  status: 403,
  body: {
    code: 'AccessDenied',
    message: 'You may not run this operation.',
    next: 'Do not retry. Ask whoever runs this app to allow it.',
  },
}

describe('an operation', () => {
  it('takes its input as the body and replies with its result', async () => {
    const { post } = start()
    const made = await post('/CreateDeal', website)
    expect(made).toMatchObject({ status: 200, body: { ...website, stage: 'open', revision: 1 } })
    expect(await post('/FindDeal', { id: made.body.id })).toEqual(made)
    const won = await post('/WinDeal', { id: made.body.id, revision: 1 })
    expect(won).toMatchObject({ status: 200, body: { stage: 'won', revision: 2 } })
    const listed = await post('/ListDeal', { where: { stage: 'won' } })
    expect(listed.status).toBe(200)
    expect(JSON.stringify(listed.body)).toContain(JSON.stringify(won.body))
  })

  it('refuses with a status, a reason and what to do next', async () => {
    const { post } = start()
    const { id } = (await post('/CreateDeal', website)).body
    expect(await post('/CreateDeal', { title: 'N', amount: 1, stage: 'won' })).toEqual({
      status: 400,
      body: {
        code: 'InvalidInput',
        message: 'The input does not fit this operation.',
        detail: 'stage: Not accepted here\ntitle: Expected a string with at least 2 code points',
        next: 'Fix what `detail` names, then call again.',
      },
    })
    expect(await post('/CreateDeal', null)).toMatchObject({
      status: 400,
      body: { code: 'InvalidInput' },
    })
    expect(await post('/FindDeal', { id: 'deal_none' })).toMatchObject({
      status: 404,
      body: { code: 'NotFound', next: expect.any(String) },
    })
    await post('/WinDeal', { id, revision: 1 })
    // An old copy is told that it is old, before the rule about closed deals runs.
    expect(await post('/WinDeal', { id, revision: 1 })).toMatchObject({
      status: 409,
      body: { code: 'Conflict' },
    })
    expect(await post('/WinDeal', { id, revision: 2 })).toEqual({
      status: 422,
      body: {
        code: 'DealNotOpen',
        message: 'This deal is already closed.',
        next: 'Leave it as it is.',
      },
    })
  })

  it('checks access from the headers of each request', async () => {
    const { grants, post, send } = start()
    const { id } = (await post('/CreateDeal', website)).body
    expect(await post('/WinDeal', { id, revision: 1 }, 'eve')).toEqual(denied)
    expect(await post('/ListDeal', {}, 'stranger')).toEqual(denied)
    const anonymous = await send('/ListDeal', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{}',
    })
    expect(anonymous).toMatchObject(denied)
    // The body cannot say who is calling.
    const claim = { id, revision: 1, authorization: 'Bearer ana' }
    expect((await post('/WinDeal', claim, 'eve')).status).toBe(400)
    grants.get('Bearer ana')!.delete('WinDeal')
    expect(await post('/WinDeal', { id, revision: 1 })).toEqual(denied)
    expect((await post('/FindDeal', { id })).body).toMatchObject({ stage: 'open', revision: 1 })
  })

  it('never sends private names, values or causes, and logs them instead', async () => {
    const { log, post } = start()
    const { id } = (await post('/CreateDeal', website)).body
    const hidden = { status: 500, body: { message: 'Something went wrong.' } }
    expect(await post('/ScoreDeal', { id, revision: 1 })).toEqual(hidden)
    expect(log.join('\n')).toContain('ScoreDeal failed with RiskTooHigh')
    expect(await post('/CrashDeal', { id, revision: 1 })).toEqual(hidden)
    expect(log.join('\n')).toContain('CrashDeal stopped on an unexpected error')
    await post('/WinDeal', { id, revision: 1 })
    const seen = [await post('/WinDeal', { id, revision: 2 }), await post('/ListDeal', {})]
    expect(JSON.stringify(seen)).not.toMatch(/risk|secret/i)
  })
})

describe('a request that reaches no operation', () => {
  const json = { 'content-type': 'application/json', authorization: 'Bearer ana' }
  const post = (body: BodyInit | null, headers: Record<string, string> = json) => ({
    method: 'POST',
    headers,
    body,
  })
  const refusal = (code: string) => ({
    code,
    message: expect.any(String),
    next: expect.any(String),
  })

  it('gets 404 on any path that is not exactly one exposed operation', async () => {
    const { send } = start()
    // DeleteDeal exists on the model, but this API does not offer it.
    for (const path of ['/DeleteDeal', '/', '/listdeal', '/ListDeal/', '/x/ListDeal', '/constructor']) {
      const { status, body } = await send(path, post('{}'))
      expect([path, status, body]).toEqual([path, 404, refusal('UnknownOperation')])
    }
  })

  it('gets 405 and the allowed method for anything but POST', async () => {
    const { send } = start()
    for (const method of ['GET', 'PUT', 'DELETE', 'OPTIONS']) {
      const { status, headers, body } = await send('/ListDeal', { method, headers: json })
      expect([status, headers.get('allow')]).toEqual([405, 'POST'])
      expect(body).toEqual(refusal('MethodNotAllowed'))
    }
  })

  it('gets 415 unless the body is declared as JSON, so other sites cannot post a form', async () => {
    const { send } = start()
    const forms = ['text/plain', 'application/x-www-form-urlencoded', 'multipart/form-data', 'text/json']
    for (const type of [...forms, 'text/plain; application/json']) {
      const { status, body } = await send('/ListDeal', post('{}', { ...json, 'content-type': type }))
      expect([type, status, body]).toEqual([type, 415, refusal('UnsupportedContentType')])
    }
    expect((await send('/ListDeal', { method: 'POST' })).status).toBe(415)
    const charset = { ...json, 'content-type': 'Application/JSON; charset=utf-8' }
    expect((await send('/ListDeal', post('{}', charset))).status).toBe(200)
  })

  it('gets 400 when the body is not JSON', async () => {
    const { send } = start()
    const quoted = [0x22, 0xff, 0x22]
    for (const body of ['{"title":', '', null, new Uint8Array(quoted)]) {
      expect(await send('/ListDeal', post(body))).toMatchObject({
        status: 400,
        body: refusal('InvalidJson'),
      })
    }
  })

  it('gets 413 above 1 MiB, without reading the rest', async () => {
    const { send } = start()
    const padded = (size: number) => `{}${' '.repeat(size - 2)}`
    expect((await send('/ListDeal', post(padded(1024 * 1024)))).status).toBe(200)
    expect(await send('/ListDeal', post(padded(1024 * 1024 + 1)))).toMatchObject({
      status: 413,
      body: refusal('BodyTooLarge'),
    })
    let sent = 0
    const endless = new ReadableStream({
      pull(controller) {
        sent += 1
        controller.enqueue(new Uint8Array(64 * 1024))
      },
    })
    const init = { ...post(endless), duplex: 'half' }
    expect((await send('/ListDeal', init)).status).toBe(413)
    expect(sent).toBeLessThan(25)
  })
})

const Ping: ExposedOperation = {
  name: 'Ping',
  description: 'Answers.',
  kind: 'read',
  input: { type: 'object' },
  failures: [],
  run: (input) => Effect.succeed({ heard: input }),
}
const ping = (path: string) =>
  new Request(`https://any.example${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: '{"a":1}',
  })

describe('api', () => {
  it('runs an operation from any package, inside your own Effect server', async () => {
    const response = await Effect.runPromise(api('Any', [Ping]).handle(ping('/Ping')))
    expect(await response.json()).toEqual({ heard: { a: 1 } })
  })

  it('puts its path before every route', async () => {
    const { fetch, dispose } = api('Any', [Ping], { path: '/api/v1' }).serve(Layer.empty)
    running.push(dispose)
    expect((await fetch(ping('/api/v1/Ping'))).status).toBe(200)
    expect((await fetch(ping('/Ping'))).status).toBe(404)
    for (const path of ['api', '/api/', '/', '/a b']) {
      expect(() => api('Any', [Ping], { path })).toThrow('cannot start a route')
    }
  })

  it('refuses names that cannot be one route each', () => {
    expect(() => api('Any', [Ping, Ping])).toThrow('Two routes are named Ping')
    expect(() => api('Any', [{ ...Ping, name: 'a/b' }])).toThrow('cannot name a route')
  })

  it('answers 500 while the app cannot start, and says nothing about why', async () => {
    const { fetch, dispose } = api('Any', [Ping]).serve(
      Layer.effectDiscard(Effect.fail(new Error('secret-password'))),
    )
    running.push(dispose)
    const response = await fetch(ping('/Ping'))
    expect([response.status, await response.json()]).toEqual([
      500,
      { message: 'Something went wrong.' },
    ])
  })

  it('takes only an app that has what the operations need', () => {
    class Clock extends Context.Service<Clock, { readonly now: number }>()('test/Clock') {}
    const Now: ExposedOperation<Clock> = {
      ...Ping,
      run: () => Effect.map(Clock, ({ now }) => ({ now })),
    }
    // @ts-expect-error This app does not run what Now needs.
    api('Any', [Now]).serve(Layer.empty)
    api('Any', [Now]).serve(Layer.succeed(Clock, { now: 1 }))
  })
})

it('outlines its operations as plain JSON, names nothing private, and serves it nowhere', async () => {
  const { outline } = Api
  expect(outline.map(({ name, kind, key }) => [name, kind, key]).slice(0, 4)).toEqual([
    ['CreateDeal', 'create', 'create'],
    ['FindDeal', 'read', 'find'],
    ['ListDeal', 'read', 'list'],
    ['WinDeal', 'change', 'win'],
  ])
  expect(JSON.parse(JSON.stringify(outline))).toEqual(outline)
  expect(JSON.stringify(outline)).not.toMatch(/risk/i)
})
