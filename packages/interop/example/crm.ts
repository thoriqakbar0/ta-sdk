import { AccessEvidence, error } from '@ta-sdk/core'
import { boolean, createTables, email, expose, model, models, text } from '@ta-sdk/db'
import { SQLite } from '@ta-sdk/db/sqlite'
import { mcp } from '@ta-sdk/interop/mcp'
import { Effect, Layer } from 'effect'

const AlreadyArchived = error('AlreadyArchived', {
  message: 'This contact is already archived.',
  next: 'Leave it as it is.',
})

const Contact = model('Contact', {
  name: text.min(2).max(100).editable(),
  email: email.unique().editable(),
  archived: boolean.default(false).readonly(),
}).actions({
  rename: { set: ['name'] },
  archive: {
    errors: [AlreadyArchived],
    *run(contact) {
      if (contact.archived) return yield* AlreadyArchived()
      return { archived: true }
    },
  },
})

// An agent can run these five operations and nothing else.
const Tools = mcp('Crm', [
  expose(Contact, ['create', 'find', 'list', 'rename', 'archive']),
])

// Who holds which token, and what they may do. It is asked on every call.
const Access = Layer.succeed(AccessEvidence, {
  resolve: ({ token }) =>
    Effect.succeed(
      token === 'sales-agent'
        ? {
            actor: { id: 'sales-agent' },
            grants: new Set(['CreateContact', 'FindContact', 'ListContact', 'RenameContact']),
          }
        : undefined,
    ),
})

const App = models('Crm', [Contact]).pipe(
  Layer.provide(Access),
  Layer.provideMerge(Layer.effectDiscard(createTables([Contact]))),
  Layer.provide(SQLite.layer({ filename: ':memory:' })),
)

await Tools.stdio({ headers: { token: process.env['CRM_TOKEN'] ?? '' } }).pipe(
  Effect.provide(App),
  Effect.runPromise,
)
