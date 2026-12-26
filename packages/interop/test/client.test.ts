import { client, records, WorkspaceChanged, NoAnswer, Refused } from '@ta-sdk/rpc/client'
import { AccessEvidence, error, type ExposedOperation } from '@ta-sdk/core'
import {
  belongsTo,
  createTables,
  datetime,
  expose,
  integer,
  model,
  models,
  oneOf,
  text,
} from '@ta-sdk/db'
import { SQLite } from '@ta-sdk/db/sqlite'
import { api } from '@ta-sdk/rpc/http'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import * as Schema from 'effect/Schema'
import { afterEach, describe, expect, expectTypeOf, it } from 'vitest'

const DealNotOpen = error('DealNotOpen', {
  message: 'This deal is already closed.',
  next: 'Leave it as it is.',
})

const Company = model('Company', { name: text.editable() })
const Deal = model('Deal', {
  title: text.min(2).editable(),
  amount: integer.min(0).editable(),
  company: belongsTo(Company).optional().editable(),
  closesAt: datetime.optional().editable(),
  stage: oneOf('open', 'won').default('open').readonly(),
  risk: text.default('risk-default'),
}).actions({
  rename: { set: ['title'] },
  win: {
    errors: [DealNotOpen],
    *run(deal) {
      if (deal.stage !== 'open') return yield* DealNotOpen()
      return { stage: 'won' }
    },
  },
  note: {
    input: Schema.Struct({ why: Schema.optionalKey(Schema.String) }),
    set: (_, { why = 'none' }) => ({ title: why }),
  },
  crash: { run: () => Effect.die(new Error('secret')) },
})

const Ping: ExposedOperation = {
  name: 'Ping',
  description: 'Answers.',
  kind: 'read',
  input: { type: 'object' },
  failures: [],
  run: (input) => Effect.succeed({ heard: input }),
}

const Api = api(
  'Crm',
  [
    expose(Company, ['create', 'list']),
    expose(Deal, [
      'create', 'update', 'delete', 'find', 'list', 'first', 'count', 'exists', 'aggregate', 'rename', 'win', 'note', 'crash',
    ]),
  ],
  { path: '/api' },
)

const running: Array<() => Promise<void>> = []
afterEach(async () => {
  await Promise.all(running.splice(0).map((stop) => stop()))
})

/** A client of a running app with its own empty database. Eve may only list deals. */
const start = (person = 'ana') => {
  const evidence = Layer.succeed(AccessEvidence, {
    resolve: ({ person: id = '' }) =>
      Effect.succeed({
        actor: { id, scope: 'studio' },
        grants: new Set(
          id === 'eve'
            ? ['ListDeal']
            : ['CreateCompany', 'ListCompany'].concat(
                ['Create', 'Update', 'Delete', 'Find', 'List', 'Rename', 'Win', 'Note', 'Crash'].map(
                  (verb) => `${verb}Deal`,
                ),
              ),
        ),
      }),
  })
  const { fetch, dispose } = Api.serve(
    models('Crm', [Company, Deal]).pipe(
      Layer.provide(evidence),
      Layer.provideMerge(Layer.effectDiscard(createTables([Company, Deal]))),
      Layer.provide(SQLite.layer({ filename: ':memory:' })),
    ),
  )
  running.push(dispose)
  const as = (id: string) =>
    client<typeof Api>('https://crm.example/api', { fetch, headers: { person: id } })
  return { crm: as(person), as }
}

const failure = (call: Promise<unknown>): Promise<unknown> =>
  call.then(
    () => {
      throw new Error('It should have failed.')
    },
    (error: unknown) => error,
  )

describe('a call', () => {
  it('runs each operation by its name, and gives what the types say', async () => {
    const { crm } = start()
    const acme = await crm.CreateCompany({ name: 'Acme' })
    const closesAt = new Date('2027-01-31T09:00:00Z')
    const made = await crm.CreateDeal({ title: 'Site', amount: 5, companyId: acme.id, closesAt })
    // A moment arrives as text, because that is what JSON can hold.
    expect(made).toMatchObject({ stage: 'open', revision: 1, closesAt: '2027-01-31T09:00:00.000Z' })
    expectTypeOf(made.closesAt).toEqualTypeOf<string | undefined>()
    expectTypeOf(made.createdAt).toEqualTypeOf<string>()
    expectTypeOf(made.stage).toEqualTypeOf<'open' | 'won'>()

    const { id } = made
    expect(await crm.FindDeal({ id })).toEqual(made)
    const changed = await crm.UpdateDeal({ id, revision: 1, changes: { amount: 7 } })
    const renamed = await crm.RenameDeal({ id, revision: changed.revision, input: { title: 'Shop' } })
    const won = await crm.WinDeal({ id, revision: renamed.revision })
    expect(won).toMatchObject({ title: 'Shop', amount: 7, stage: 'won', revision: 4 })

    const page = await crm.ListDeal({ where: { stage: 'won' }, orderBy: { amount: 'desc' }, limit: 1 })
    expect(page).toEqual({ items: [won], hasMore: false, nextCursor: null })
    expect(await crm.ListDeal()).toEqual(page)
    expect(await crm.FirstDeal()).toEqual(won)
    expect(await crm.CountDeal({ where: { createdAt: { min: made.createdAt } } })).toEqual({ count: 1 })
    expect(await crm.ExistsDeal({ where: { amount: { min: 8 } } })).toEqual({ exists: false })
    expect(await crm.DeleteDeal({ id, revision: 4 })).toEqual({ deleted: id })
  })

  it('adds up in the database, and gives each result under its name', async () => {
    const { crm, as } = start()
    const closesAt = new Date('2027-01-31T09:00:00Z')
    await crm.CreateDeal({ title: 'Site', amount: 5, closesAt })
    await crm.CreateDeal({ title: 'Shop', amount: 7 })
    const aggregates = {
      worth: { kind: 'sum', field: 'amount' },
      large: { kind: 'count', where: { amount: { min: 6 } } },
      last: { kind: 'max', field: 'closesAt', where: { closesAt: { min: closesAt } } },
      none: { kind: 'avg', field: 'amount', where: { stage: 'won' } },
    } as const
    const found = await crm.AggregateDeal({ aggregates })
    expect(found).toEqual({ worth: 12, large: 1, last: '2027-01-31T09:00:00.000Z', none: null })
    expectTypeOf(found).toEqualTypeOf<Readonly<Record<string, number | string | null>>>()
    expect(await as('eve').AggregateDeal({ where: { title: 'Shop' }, aggregates })).toMatchObject({ worth: 7 })
    // @ts-expect-error a private field
    const hidden = await failure(crm.AggregateDeal({ aggregates: { a: { kind: 'min', field: 'risk' } } }))
    expect(hidden).toMatchObject({ code: 'InvalidInput', detail: expect.stringContaining('aggregates.a.field') })
    expect(JSON.stringify(hidden)).not.toContain('risk-default')

    const largest = Number.MAX_SAFE_INTEGER
    await crm.CreateDeal({ title: 'Moon', amount: largest })
    const failed = await failure(crm.AggregateDeal({ aggregates }))
    expect(crm.AggregateDeal.refused(failed) && failed.code === 'SumTooLarge' && failed.detail).toBe('amount')
  })

  it('can leave out an action input that needs nothing', async () => {
    const { crm } = start()
    const { id } = await crm.CreateDeal({ title: 'Site', amount: 5 })
    expect((await crm.NoteDeal({ id, revision: 1 })).title).toBe('none')
    expect((await crm.NoteDeal({ id, revision: 2, input: { why: 'late' } })).title).toBe('late')
  })

  it('refuses what JSON would turn into something else', async () => {
    const { crm } = start()
    const closesAt = new Date('2027-01-31T09:00:00Z')
    const made = await crm.CreateDeal({ title: 'Site', amount: 5, closesAt })
    const { id } = made
    const changes = { amount: Number('12,5'), closesAt: new Date('nope'), title: undefined }
    const refusal = await failure(crm.UpdateDeal({ id, revision: 1, changes }))
    expect(crm.UpdateDeal.refused(refusal)).toBe(true)
    expect(refusal).toMatchObject({
      code: 'InvalidInput',
      detail:
        'changes.amount: Expected a finite number\nchanges.closesAt: Expected a real date\n' +
        'changes.title: Expected a value, or leave it out',
    })
    expect(await crm.FindDeal({ id })).toEqual(made)
    // It would count every deal.
    const all = await failure(crm.CountDeal({ where: { title: undefined } }))
    expect(all).toMatchObject({ code: 'InvalidInput' })
    expect((await crm.ListDeal({ after: undefined })).items).toEqual([made])
  })

  it('knows only what the API offers and what each operation takes', () => {
    const check = async () => {
      const { crm } = start()
      const { items } = await crm.ListDeal()
      const deal = items[0]!
      // @ts-expect-error This API does not offer it.
      await crm.DeleteCompany({ id: 'company_1', revision: 1 })
      // @ts-expect-error A private field.
      deal.risk
      // @ts-expect-error A record from the API is plain data.
      deal.win
      // @ts-expect-error Nobody sets the stage by hand.
      await crm.UpdateDeal({ id: deal.id, revision: 1, changes: { stage: 'won' } })
      // @ts-expect-error The id of a company is not the id of a deal.
      await crm.FindDeal({ id: 'company_1' })
      // @ts-expect-error A change needs the revision that was read.
      await crm.WinDeal({ id: deal.id })
      // @ts-expect-error A whole record is more than it takes. Pass its id and revision.
      await crm.WinDeal(deal)
      // @ts-expect-error Private fields cannot be compared.
      await crm.ListDeal({ where: { risk: 'high' } })
      // @ts-expect-error Also beside a condition that is right.
      await crm.ListDeal({ where: { stage: 'open', risk: 'high' } })
      // @ts-expect-error Also inside a condition.
      await crm.ListDeal({ where: { amount: { min: 1, mix: 2 } } })
      // @ts-expect-error Only fields a caller may set.
      await crm.UpdateDeal({ id: deal.id, revision: 1, changes: { amount: 2, stage: 'won' } })
      // Null is how an empty field is found.
      await crm.ListDeal({ where: { closesAt: null, companyId: { oneOf: ['company_1'] } } })
      // @ts-expect-error The title is needed.
      await crm.RenameDeal({ id: deal.id, revision: 1 })
    }
    expect(check).toBeTypeOf('function')
  })

  it('also calls operations from any package, whose types it does not know', async () => {
    const Any = api('Any', [Ping])
    const { fetch, dispose } = Any.serve(Layer.empty)
    running.push(dispose)
    const any = client<typeof Any>('https://any.example', { fetch })
    const reply = await any['Ping']!({ a: 1 })
    expectTypeOf(reply).toBeUnknown()
    expect(reply).toEqual({ heard: { a: 1 } })
  })
})

describe('a refusal', () => {
  it('says why, and its codes are checked', async () => {
    const { crm, as } = start()
    const deal = await crm.CreateDeal({ title: 'Site', amount: 5 })
    const { id } = deal
    const won = await crm.WinDeal({ id, revision: 1 })

    const again = await failure(crm.WinDeal({ id, revision: won.revision }))
    expect(again).toBeInstanceOf(Refused)
    expect(again).toMatchObject({
      operation: 'WinDeal',
      status: 422,
      code: 'DealNotOpen',
      message: 'This deal is already closed.',
      next: 'Leave it as it is.',
    })
    if (!crm.WinDeal.refused(again)) throw again
    expectTypeOf(again.code).toEqualTypeOf<
      | 'AccessDenied' | 'BodyTooLarge' | 'Conflict' | 'DealNotOpen' | 'InvalidChange' | 'InvalidInput'
      | 'MissingReference' | 'NotFound' | 'NotUnique' | 'UnknownOperation' | undefined
    >()
    // @ts-expect-error No refusal of WinDeal has this code.
    expect(again.code === 'DealNotOpne').toBe(false)
    expect(crm.CreateDeal.refused(again)).toBe(false)

    expect(await failure(crm.WinDeal({ id, revision: 1 }))).toMatchObject({ status: 409, code: 'Conflict' })
    expect(await failure(as('eve').WinDeal({ id, revision: 2 }))).toMatchObject({ status: 403, code: 'AccessDenied' })
    expect(await failure(crm.CreateDeal({ title: 'S', amount: 5 }))).toMatchObject({
      code: 'InvalidInput',
      detail: 'title: Expected a string with at least 2 code points',
    })
    const crash = await failure(crm.CrashDeal({ id, revision: 2 }))
    expect(crash).toMatchObject({ status: 500, code: undefined, message: 'Something went wrong.' })
  })

  it('is UnknownOperation when the running app no longer offers it', async () => {
    const { crm } = start()
    const gone = await failure((crm as any).ArchiveDeal({}))
    expect(gone).toMatchObject({ status: 404, code: 'UnknownOperation' })
  })
})

describe('no answer', () => {
  const answering = (fetch: (request: Request) => Promise<Response>) =>
    client<typeof Api>('https://crm.example/api', { fetch })

  it('is its own error, because the operation may have run', async () => {
    const offline = new TypeError('fetch failed')
    const lost = await failure(answering(() => Promise.reject(offline)).ListDeal())
    expect(lost).toBeInstanceOf(NoAnswer)
    expect(lost).toMatchObject({ operation: 'ListDeal', cause: offline })
    for (const reply of [
      new Response('<h1>Bad gateway</h1>', { status: 502 }),
      Response.json({ error: 'busy' }, { status: 503 }),
      Response.json({ message: 'Endpoint request timed out' }, { status: 504 }),
      Response.json(null, { status: 500 }),
      new Response('{"items":[', { status: 200 }),
    ]) {
      const error = await failure(answering(async () => reply).ListDeal())
      expect(error).toBeInstanceOf(NoAnswer)
      expect(answering(fetch).ListDeal.refused(error)).toBe(false)
    }
  })

  it('stops waiting when asked, with your own reason', async () => {
    const controller = new AbortController()
    // This fetch never answers, and does not know about the signal.
    const waiting = answering(() => new Promise(() => {})).ListDeal({}, { signal: controller.signal })
    controller.abort('left the page')
    expect(await failure(waiting)).toBe('left the page')
  })

  it('sends nothing when stopped before it could', async () => {
    const { crm } = start()
    const stopped = { signal: AbortSignal.abort('stop') }
    expect(await failure(crm.CreateDeal({ title: 'ghost', amount: 1 }, stopped))).toBe('stop')
    expect(await crm.CountDeal()).toEqual({ count: 0 })

    let sent = 0
    const controller = new AbortController()
    let give = (_: HeadersInit) => {}
    const slow = client<typeof Api>('https://crm.example/api', {
      headers: () => new Promise((resolve) => (give = resolve)),
      fetch: async () => {
        sent += 1
        return Response.json({ count: 0 })
      },
    })
    const waiting = slow.CountDeal({}, { signal: controller.signal })
    controller.abort('stop')
    expect(await failure(waiting)).toBe('stop')
    give({})
    await new Promise((resolve) => setTimeout(resolve, 10))
    expect(sent).toBe(0)
  })
})

describe('client', () => {
  it('asks for headers again on each call, and always sends JSON', async () => {
    const seen: Array<string> = []
    let count = 0
    const crm = client<typeof Api>('https://crm.example/api', {
      headers: async () => ({ authorization: `Bearer ${++count}`, 'content-type': 'text/plain' }),
      fetch: async (request) => {
        const { method, url, headers } = request
        seen.push([method, url, headers.get('authorization'), headers.get('content-type')].join(' '))
        return Response.json({ count: 0 })
      },
    })
    await crm.CountDeal()
    await crm.CountDeal()
    expect(seen).toEqual([
      'POST https://crm.example/api/CountDeal Bearer 1 application/json',
      'POST https://crm.example/api/CountDeal Bearer 2 application/json',
    ])
  })

  it('can be awaited, printed and passed around without calling anything', async () => {
    const urls: Array<string> = []
    const crm = client<typeof Api>('https://crm.example/api/', {
      fetch: async ({ url }) => {
        urls.push(url)
        return Response.json({ count: 0 })
      },
    })
    expect([JSON.stringify(crm), String(crm)]).toEqual(['{}', '[object Object]'])
    await crm.CountDeal()
    expect(urls).toEqual(['https://crm.example/api/CountDeal'])
    expect(await Promise.resolve(crm)).toBe(crm)
    expect(crm.WinDeal).toBe(crm.WinDeal)
  })

  it('has the name of each call on it, and its types for TypeScript alone', () => {
    const { crm } = start()
    expect([crm.WinDeal.operation, crm.ListDeal.operation]).toEqual(['WinDeal', 'ListDeal'])
    expect('~types' in crm.WinDeal).toBe(false)
    type Types = NonNullable<typeof crm.CountDeal['~types']>
    expectTypeOf<Types['output']>().toEqualTypeOf<{ readonly count: number }>()
    expectTypeOf<Types['code']>().toEqualTypeOf<'AccessDenied' | 'InvalidInput'>()
  })
})

describe('record actions', () => {
  const row = { id: 'deal_test', revision: 1, title: 'Home' } as const

  it('binds a snapshot, returns a fresh handle and keeps errors and JSON plain', async () => {
    const sent: unknown[] = []
    const api = client<typeof Api>('https://app.example', {
      fetch: async request => {
        sent.push(await request.json())
        if (sent.length === 1) return Response.json(row)
        if (sent.length === 2) return Response.json({ ...row, revision: 2, title: 'About' })
        return Response.json({ code: 'Conflict', message: 'Read again.' }, { status: 409 })
      },
    })
    const find = records(api.FindDeal, { rename: api.RenameDeal }, () => 1)
    const deal = await find(row.id)
    const next = await deal.rename({ title: 'About' })
    expect(next.revision).toBe(2)
    expect(next.rename.operation).toBe('RenameDeal')
    expect(JSON.parse(JSON.stringify(deal))).toEqual(row)
    const conflict = await failure(deal.rename({ title: 'Stale' }))
    expect(deal.rename.refused(conflict)).toBe(true)
    expect(conflict).toMatchObject({ code: 'Conflict' })
    expect(sent).toEqual([
      { id: row.id },
      { id: row.id, revision: 1, input: { title: 'About' } },
      { id: row.id, revision: 1, input: { title: 'Stale' } },
    ])
    expectTypeOf<NonNullable<typeof deal.rename['~types']>['code']>()
      .toEqualTypeOf<NonNullable<typeof api.RenameDeal['~types']>['code']>()
    const invalid = () => {
      // @ts-expect-error A lookup does not take a revision.
      records(api.FindDeal, { refresh: api.FindDeal }, () => 1)
      // @ts-expect-error UpdateDeal takes changes instead of action input.
      records(api.FindDeal, { edit: api.UpdateDeal }, () => 1)
      // @ts-expect-error Only the action's input belongs on a bound call.
      deal.rename({ title: 'About', revision: 1 })
    }
    expect(invalid).toBeTypeOf('function')
  })

  it('checks the workspace on delayed replies and again after asynchronous headers', async () => {
    let generation = 1
    let sent = 0
    const waiting = Promise.withResolvers<void>()
    const api = client<typeof Api>('https://app.example', {
      headers: async () => {
        if (sent === 2) await waiting.promise
        return {}
      },
      fetch: async () => {
        sent++
        return Response.json(row)
      },
    })
    const find = records(api.FindDeal, { rename: api.RenameDeal }, () => generation)
    const loading = find(row.id)
    await Promise.resolve()
    generation++
    await expect(loading).rejects.toBeInstanceOf(WorkspaceChanged)
    const deal = await find(row.id)
    const saving = deal.rename({ title: 'Later' })
    generation++
    waiting.resolve()
    await expect(saving).rejects.toBeInstanceOf(WorkspaceChanged)
    expect(sent).toBe(2)
  })

  it('rejects collisions and forwards cancellation and uncertain delivery without retries', async () => {
    let writes = 0
    const api = client<typeof Api>('https://app.example', {
      fetch: async request => {
        if (request.url.endsWith('/FindDeal')) return Response.json(row)
        writes++
        throw new Error('Lost reply')
      },
    })
    await expect(records(api.FindDeal, { title: api.RenameDeal }, () => 1)(row.id))
      .rejects.toThrow('Cannot bind')
    const deal = await records(api.FindDeal, { rename: api.RenameDeal }, () => 1)(row.id)
    const signal = AbortSignal.abort('cancel')
    await expect(deal.rename({ title: 'A' }, { signal })).rejects.toBe('cancel')
    await expect(deal.rename({ title: 'B' })).rejects.toBeInstanceOf(NoAnswer)
    expect(writes).toBe(1)
  })
})
