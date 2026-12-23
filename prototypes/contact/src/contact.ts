import * as Domain from '@alchemy.run/domain'
import * as Effect from 'effect/Effect'
import * as Schema from 'effect/Schema'
import { Access, CurrentActor } from './access.ts'
import { ContactStore } from './store.ts'

export const ContactRow = Schema.Struct({
  id: Schema.String,
  workspaceId: Schema.String,
  name: Schema.String,
  email: Schema.String,
})

export class ContactCreated extends Domain.Event('ContactCreated', {
  workspaceId: Schema.String,
  name: Schema.String,
  email: Schema.String,
}) {}

export class ContactExists extends Domain.Rejection('ContactExists') {}

export class EmailTaken extends Domain.Rejection('EmailTaken') {}

export class CreateContact extends Domain.Command('CreateContact', {
  middleware: [Access],
  input: { contactId: Schema.String, name: Schema.String, email: Schema.String },
  events: [ContactCreated],
  rejects: [ContactExists, EmailTaken],
}) {}

export class Contact extends Domain.Aggregate('Contact', {
  id: Schema.String,
  state: Schema.Struct({ created: Schema.Boolean }),
  initial: { created: false },
  commands: [CreateContact],
  keyOf: (command) => command.contactId,
  decide: {
    CreateContact: Effect.fn(function* (contact, command) {
      if (contact.created) return yield* new ContactExists()
      // The scope comes from the verified actor, never from the input.
      const { workspaceId } = yield* CurrentActor
      return [new ContactCreated({ workspaceId, name: command.name, email: command.email })]
    }),
  },
  evolve: { ContactCreated: () => ({ created: true }) },
}) {}

export class ContactRows extends Domain.Projection('ContactRows', {
  from: [Contact],
  key: Contact,
  on: [ContactCreated],
}) {}

export const ContactRowsLive = ContactRows.toLayer(
  Effect.gen(function* () {
    const store = yield* ContactStore
    return Effect.fn(function* (batch) {
      yield* store.insert(
        batch.map(({ key, event }) => ({
          id: key.id,
          workspaceId: event.workspaceId,
          name: event.name,
          email: event.email,
        })),
      )
    })
  }),
)

export class ListContacts extends Domain.Query('ListContacts', {
  input: {},
  success: Schema.Array(ContactRow),
  waitsFor: [ContactRows],
  middleware: [Access],
}) {}

export const ListContactsLive = ListContacts.toLayer(
  Effect.gen(function* () {
    const store = yield* ContactStore
    return Effect.fn(function* () {
      return yield* store.list((yield* CurrentActor).workspaceId)
    })
  }),
)

export class Crm extends Domain.Model('Crm', {
  aggregates: [Contact],
  projections: [ContactRows],
  queries: [ListContacts],
}) {}

export class CrmApi extends Domain.Api('CrmApi', {
  model: Crm,
  commands: ['CreateContact'],
  queries: ['ListContacts'],
}) {}

/** The same contact with its row written by the platform, so no projection is needed. */
export class ListStoredContacts extends Domain.Query('ListStoredContacts', {
  input: {},
  success: Schema.Array(ContactRow),
  middleware: [Access],
}) {}

export const ListStoredContactsLive = ListStoredContacts.toLayer(
  Effect.gen(function* () {
    const store = yield* ContactStore
    return Effect.fn(function* () {
      return yield* store.list((yield* CurrentActor).workspaceId)
    })
  }),
)

export class SqlCrm extends Domain.Model('SqlCrm', {
  aggregates: [Contact],
  queries: [ListStoredContacts],
}) {}

export class SqlCrmApi extends Domain.Api('SqlCrmApi', {
  model: SqlCrm,
  commands: ['CreateContact'],
  queries: ['ListStoredContacts'],
}) {}
