import { AccessEvidence, error } from '@ta-sdk/core'
import { createTables, expose, integer, model, models, oneOf, text } from '@ta-sdk/db'
import { SQLite } from '@ta-sdk/db/sqlite'
import { api } from '@ta-sdk/interop/http'
import { Effect, Layer } from 'effect'

const DealNotOpen = error('DealNotOpen', {
  message: 'This deal is already closed.',
  next: 'Leave it as it is.',
})

const Deal = model('Deal', {
  title: text.min(2).max(80).editable(),
  amount: integer.min(0).editable(), // whole dollars
  stage: oneOf('open', 'won').default('open').readonly(),
}).actions({
  win: {
    errors: [DealNotOpen],
    *run(deal) {
      if (deal.stage !== 'open') return yield* DealNotOpen()
      return { stage: 'won' }
    },
  },
})

// The page can run these three operations and nothing else.
export const Api = api('Crm', [expose(Deal, ['create', 'list', 'win'])], { path: '/api' })

// Who works here, and what each may do. Ben may not win a deal.
export const people = [
  { id: 'ana', name: 'Ana', grants: ['ListDeal', 'CreateDeal', 'WinDeal'] },
  { id: 'ben', name: 'Ben', grants: ['ListDeal', 'CreateDeal'] },
]

// A stand-in for sign-in: the page just says who it is. A real app checks a session here.
const Access = Layer.succeed(AccessEvidence, {
  resolve: ({ 'demo-person': id }) => {
    const person = people.find((one) => one.id === id)
    return Effect.succeed(
      person && { actor: { id: person.id, scope: 'studio' }, grants: new Set(person.grants) },
    )
  },
})

// Kept in memory, so every start is a fresh one.
export const App = models('Crm', [Deal]).pipe(
  Layer.provide(Access),
  Layer.provideMerge(Layer.effectDiscard(createTables([Deal]))),
  Layer.provide(SQLite.layer({ filename: ':memory:' })),
)
