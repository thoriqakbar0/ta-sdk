import { AccessEvidence, error } from '@ta-sdk/core'
import { belongsTo, createTables, date, expose, integer, model, models, oneOf, text } from '@ta-sdk/db'
import { SQLite } from '@ta-sdk/db/sqlite'
import { client } from '@ta-sdk/interop/client'
import { api } from '@ta-sdk/interop/http'
import { Effect, Layer } from 'effect'

const DealNotOpen = error('DealNotOpen', { message: 'This deal is already closed.', next: 'Leave it as it is.' })

const Company = model('Company', { name: text.unique().editable() })
const Deal = model('Deal', {
  title: text.min(2).max(20).editable(),
  amount: integer.min(0).editable(),
  company: belongsTo(Company).optional().editable(),
  closesOn: date.optional().editable(),
  payer: belongsTo(Company).optional(),
  source: oneOf('web', 'friend').optional().editable(),
  stage: oneOf('open', 'won').default('open').readonly(),
}).actions({
  rename: { set: ['title'] },
  win: {
    errors: [DealNotOpen],
    *run(deal) {
      if (deal.stage !== 'open') return yield* DealNotOpen()
      return { stage: 'won' }
    },
  },
  // Its link is private, so nobody outside may hear which record is missing.
  bill: { set: { payerId: 'company_gone' as never } },
  crash: { run: () => Effect.die(new Error('secret')) },
})

export const Api = api('Crm', [
  expose(Company, ['create']),
  expose(Deal, ['create', 'update', 'list', 'rename', 'win', 'bill', 'crash']),
])

const grants = ['CreateCompany', 'CreateDeal', 'UpdateDeal', 'ListDeal', 'RenameDeal', 'WinDeal', 'BillDeal', 'CrashDeal']

/** The real app in this process, with its own empty database. */
export const start = () => {
  const app = Api.serve(
    models('Crm', [Company, Deal]).pipe(
      Layer.provide(
        Layer.succeed(AccessEvidence, {
          resolve: () => Effect.succeed({ actor: { id: 'ana' }, grants: new Set(grants) }),
        }),
      ),
      Layer.provideMerge(Layer.effectDiscard(createTables([Company, Deal]))),
      Layer.provide(SQLite.layer({ filename: ':memory:' })),
    ),
  )
  return { crm: client<typeof Api>('http://crm.example', { fetch: app.fetch }), stop: app.dispose }
}

/** A call that waits until the test answers it. */
interface Waiting {
  readonly operation: string
  readonly input: any
  readonly give: (result: object) => Promise<void>
  readonly refuse: (status: number, body: object) => Promise<void>
  readonly fail: (error: unknown) => Promise<void>
}

/** Lets everything that is ready to run do so. */
export const settle = () => new Promise<void>((resolve) => setTimeout(resolve))

/** The same typed client, whose every call is answered by hand, so a test decides the order. */
export const byHand = () => {
  const calls: Array<Waiting> = []
  const crm = client<typeof Api>('http://crm.example', {
    fetch: async (request) => {
      const input = await request.json()
      return new Promise<Response>((resolve, reject) => {
        calls.push({
          operation: new URL(request.url).pathname.slice(1),
          input,
          give: (result) => (resolve(Response.json(result)), settle()),
          refuse: (status, body) => (resolve(Response.json(body, { status })), settle()),
          fail: (error) => (reject(error), settle()),
        })
      })
    },
  })
  return { crm, calls }
}

/** One page of a list, as the API gives it. */
export const page = (titles: ReadonlyArray<string>, nextCursor: string | null = null) => ({
  items: titles.map((title) => ({ id: `deal_${title}`, title })),
  hasMore: nextCursor !== null,
  nextCursor,
})
