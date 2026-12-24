import { randomBytes } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import { auth } from '@ta-sdk/auth'
import { error } from '@ta-sdk/core'
import { createTables, expose, integer, model, models, oneOf, text } from '@ta-sdk/db'
import { SQLite } from '@ta-sdk/db/sqlite'
import { api } from '@ta-sdk/interop/http'
import { Layer } from 'effect'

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

// The hosts and the secret below suit a demo on your own machine. A real app reads both
// from its settings, and keeps its database.
export const Auth = auth({
  database: new DatabaseSync(':memory:'),
  secret: randomBytes(32).toString('hex'),
  address: { hosts: ['localhost:*', '127.0.0.1:*'] },
  // What each role may do. A member may not win a deal.
  roles: {
    owner: ['ListDeal', 'CreateDeal', 'WinDeal'],
    member: ['ListDeal', 'CreateDeal'],
  },
})

// Kept in memory, so every start is a fresh one.
export const App = models('Crm', [Deal]).pipe(
  Layer.provide(Auth.evidence),
  Layer.provideMerge(Layer.effectDiscard(createTables([Deal]))),
  Layer.provide(SQLite.layer({ filename: ':memory:' })),
)
