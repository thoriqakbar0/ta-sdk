import { randomBytes } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import { auth } from '@ta-sdk/auth'
import { error } from '@ta-sdk/core'
import {
  belongsTo,
  boolean,
  createTables,
  date,
  email,
  expose,
  integer,
  model,
  models,
  oneOf,
  text,
  url,
} from '@ta-sdk/db'
import { SQLite } from '@ta-sdk/db/sqlite'
import { api } from '@ta-sdk/interop/http'
import { Layer } from 'effect'

const Company = model('Company', {
  name: text.min(1).max(80).editable(),
  industry: oneOf('food', 'health', 'retail', 'education', 'travel').editable(),
  city: text.max(60).editable(),
  website: url.nullable().default(null).editable(),
})

const Person = model('Person', {
  name: text.min(1).max(80).editable(),
  job: text.max(80).editable(),
  email: email.editable(),
  company: belongsTo(Company).editable(),
})

const DealClosed = error('DealClosed', {
  message: 'This deal is already closed.',
  next: 'Leave it as it is.',
})

const isClosed = ({ stage }: { stage: string }) => stage === 'won' || stage === 'lost'

const Deal = model('Deal', {
  title: text.min(2).max(80).editable(),
  company: belongsTo(Company).editable(),
  amount: integer.min(0).editable(), // whole dollars
  closesOn: date.editable(),
  stage: oneOf('lead', 'proposal', 'won', 'lost').default('lead').readonly(),
}).actions({
  propose: {
    errors: [DealClosed],
    *run(deal) {
      if (isClosed(deal)) return yield* DealClosed()
      return { stage: 'proposal' }
    },
  },
  win: {
    errors: [DealClosed],
    *run(deal) {
      if (isClosed(deal)) return yield* DealClosed()
      return { stage: 'won' }
    },
  },
  lose: {
    errors: [DealClosed],
    *run(deal) {
      if (isClosed(deal)) return yield* DealClosed()
      return { stage: 'lost' }
    },
  },
})

const Task = model('Task', {
  title: text.min(2).max(120).editable(),
  deal: belongsTo(Deal).editable(),
  due: date.editable(),
  status: oneOf('to do', 'done').default('to do').readonly(),
}).actions({
  finish: { set: { status: 'done' } },
  reopen: { set: { status: 'to do' } },
})

/** A setting: one record for the whole workspace. */
const Money = model('Money', {
  currency: oneOf('USD', 'EUR', 'GBP').editable(),
  only: boolean.default(true).unique(), // so a second one is refused
})

const usual = ['list', 'count', 'create', 'update', 'delete'] as const

// The page can run these operations and nothing else. It draws itself from them too.
export const Api = api(
  'Crm',
  [
    expose(Deal, [...usual, 'aggregate', 'propose', 'win', 'lose']),
    expose(Company, usual),
    expose(Person, usual),
    expose(Task, [...usual, 'finish', 'reopen']),
    expose(Money, ['list', 'create', 'update']),
  ],
  { path: '/api' },
)

const everything = Api.outline.map(({ name }) => name)

// The hosts and the secret below suit a demo on your own machine. A real app reads both
// from its settings, and keeps its database.
export const Auth = auth({
  database: new DatabaseSync(':memory:'),
  secret: randomBytes(32).toString('hex'),
  address: { hosts: ['localhost:*', '127.0.0.1:*'] },
  // What each role may do. A member may not close a deal, delete anything or change a setting.
  roles: {
    owner: everything,
    member: everything.filter(
      (name) => !/^(Win|Lose|Delete)/.test(name) && !/^(Create|Update)Money/.test(name),
    ),
  },
})

const all = [Deal, Company, Person, Task, Money] as const

// Kept in memory, so every start is a fresh one.
export const App = models('Crm', all).pipe(
  Layer.provide(Auth.evidence),
  Layer.provideMerge(Layer.effectDiscard(createTables(all))),
  Layer.provide(SQLite.layer({ filename: ':memory:' })),
)
