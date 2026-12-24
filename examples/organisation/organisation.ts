import { randomBytes } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import { auth, memberOperations } from '@ta-sdk/auth'
import {
  belongsTo,
  boolean,
  createTables,
  date,
  email,
  expose,
  integer,
  itself,
  model,
  models,
  oneOf,
  text,
} from '@ta-sdk/db'
import { SQLite } from '@ta-sdk/db/sqlite'
import { api } from '@ta-sdk/interop/http'
import { Layer } from 'effect'

/** What every unit can decide for itself. `null` follows the unit above it. */
const settings = {
  currency: oneOf('USD', 'EUR', 'GBP').nullable(),
  holidayDays: integer.min(0).max(60).nullable(),
  remoteWork: boolean.nullable(),
}

/** Every level is one model, so a level more or less changes nothing here. */
const Unit = model('Unit', {
  name: text.min(1).max(80).editable(),
  kind: oneOf('company', 'region', 'branch', 'team', 'squad').editable(),
  parent: belongsTo(itself).nullable().default(null).editable(),
  currency: settings.currency.default(null).readonly(),
  holidayDays: settings.holidayDays.default(null).readonly(),
  remoteWork: settings.remoteWork.default(null).readonly(),
})
  // Which link decides who sees a record. A role in one unit reaches that unit and all below it.
  .access({ within: 'parent' })
  .actions({
    // Apart from `update`, so that a role can change units without deciding their settings.
    configure: {
      input: {
        currency: settings.currency.optional(),
        holidayDays: settings.holidayDays.optional(),
        remoteWork: settings.remoteWork.optional(),
      },
      set: (_unit, input) => input,
    },
  })

const Project = model('Project', {
  title: text.min(2).max(80).editable(),
  unit: belongsTo(Unit).editable(),
  budget: integer.min(0).editable(), // in the currency of its unit
  endsOn: date.editable(),
  status: oneOf('planned', 'active', 'done').default('planned').readonly(),
})
  .access({ within: 'unit' })
  .actions({
    start: { set: { status: 'active' } },
    finish: { set: { status: 'done' } },
  })

const Person = model('Person', {
  name: text.min(1).max(80).editable(),
  job: text.max(80).editable(),
  email: email.editable(),
  unit: belongsTo(Unit).editable(),
}).access({ within: 'unit' })

const usual = ['list', 'aggregate', 'create', 'update', 'delete'] as const

export const Api = api(
  'Organisation',
  [
    expose(Unit, [...usual, 'configure']),
    expose(Project, [...usual, 'start', 'finish']),
    expose(Person, usual),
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
  // What each role may do. Where it holds is said when somebody gets it: see `addMember` in demo.ts.
  roles: {
    // Whoever may give roles can give every role, so only the owner may.
    owner: [...everything, ...memberOperations],
    // Given in one unit, it holds there and in all below it.
    manager: everything,
    // Adds and edits projects and people, and leaves the units as they are.
    member: everything.filter((name) => !/^(Create|Update|Delete|Configure)Unit$|^Delete/.test(name)),
    // Sees the units and their projects, and not who works there.
    guest: ['ListUnit', 'ListProject'],
  },
})

const all = [Unit, Project, Person] as const

// Kept in memory, so every start is a fresh one.
export const App = models('Organisation', all).pipe(
  Layer.provide(Auth.evidence),
  Layer.provideMerge(Layer.effectDiscard(createTables(all))),
  Layer.provide(SQLite.layer({ filename: ':memory:' })),
)
