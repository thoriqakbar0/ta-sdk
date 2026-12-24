import { client, NoAnswer, Refused } from '@ta-sdk/interop/client'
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
import { api } from '@ta-sdk/interop/http'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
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
      'create', 'update', 'delete', 'find', 'list', 'first', 'count', 'exists', 'rename', 'win', 'crash',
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
                ['Create', 'Update', 'Delete', 'Find', 'List', 'Rename', 'Win', 'Crash'].map(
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
      new Response('{"items":[', { status: 200 }),
    ]) {
      const error = await failure(answering(async () => reply).ListDeal())
      expect(error).toBeInstanceOf(NoAnswer)
      expect(answering(fetch).ListDeal.refused(error)).toBe(false)
    }
  })

  it('stops waiting when asked, with your own reason', async () => {
    const { signal, abort } = (() => {
      const controller = new AbortController()
      return { signal: controller.signal, abort: () => controller.abort('left the page') }
    })()
    const waiting = answering(
      (request) =>
        new Promise((_, reject) => {
          request.signal.addEventListener('abort', () => reject(request.signal.reason))
        }),
    ).ListDeal({}, { signal })
    abort()
    expect(await failure(waiting)).toBe('left the page')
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

  it('can be awaited and passed around like any value', async () => {
    const crm = client<typeof Api>('https://crm.example/api')
    expect(await Promise.resolve(crm)).toBe(crm)
    expect(crm.WinDeal).toBe(crm.WinDeal)
  })
})
