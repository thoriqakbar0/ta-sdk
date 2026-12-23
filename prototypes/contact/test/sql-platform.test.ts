import * as Domain from '@alchemy.run/domain'
import * as D1Client from '@effect/sql-d1/D1Client'
import * as SqliteClient from '@effect/sql-sqlite-node/SqliteClient'
import { describe, expect, it } from '@effect/vitest'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import * as SqlClient from 'effect/sql/SqlClient'
import { AccessLive, Evidence } from '../src/access.ts'
import { ListStoredContactsLive, SqlCrm, SqlCrmApi } from '../src/contact.ts'
import {
  type AtomicWrite,
  createPlatformTables,
  D1AtomicWrite,
  type RowMapping,
  SqliteAtomicWrite,
  sqlPlatform,
} from '../src/sql-platform.ts'
import { type ContactStore, createTable, D1Store, SqliteStore } from '../src/store.ts'
import { localD1 } from './local-d1.ts'

const migrate = Layer.effectDiscard(
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient
    for (const statement of [...createTable, ...createPlatformTables]) yield* sql.unsafe(statement)
  }),
)

const Sqlite = Layer.mergeAll(SqliteStore, SqliteAtomicWrite, migrate).pipe(
  Layer.provideMerge(SqliteClient.layer({ filename: ':memory:' })),
)
const LocalD1 = Layer.unwrap(
  Effect.map(localD1, (db) =>
    Layer.mergeAll(D1Store, D1AtomicWrite, migrate).pipe(Layer.provideMerge(D1Client.layer({ db }))),
  ),
)

type Created = { workspaceId: string; name: string; email: string }

const contactRows: RowMapping = {
  write: (sql, id, event) => {
    const { workspaceId, name, email } = event as Created
    return [sql`INSERT INTO contacts VALUES (${id}, ${workspaceId}, ${name}, ${email})`]
  },
  refused: { 'contacts.workspaceId, contacts.email': { _tag: 'EmailTaken' } },
}

const allowAll = Layer.succeed(Evidence, {
  resolve: (headers) =>
    Effect.succeed({
      actor: { id: 'ana', workspaceId: headers['x-workspace'] ?? 'w1' },
      grants: new Set(['CreateContact', 'ListStoredContacts']),
    }),
})

/** Everything the process holds in memory. Built again, it is a restart. */
const process = AccessLive.pipe(
  Layer.provide(allowAll),
  Layer.provideMerge(SqlCrm.layer(ListStoredContactsLive)),
  Layer.provide(sqlPlatform({ Contact: contactRows })),
  Layer.provide(Domain.InMemory),
)

const contact = (contactId: string, email = `${contactId}@example.com`) => ({
  contactId,
  name: contactId,
  email,
})

const ids = (rows: ReadonlyArray<{ readonly id: string }>) => rows.map(({ id }) => id)

type Database = Layer.Layer<ContactStore | AtomicWrite | SqlClient.SqlClient>

const databases: ReadonlyArray<readonly [string, Database]> = [
  ['SQLite', Layer.orDie(Sqlite)],
  ['local D1', Layer.orDie(LocalD1)],
]

for (const [name, database] of databases) {
  describe(`events and rows in one ${name} write`, () => {
    const session = <A, E, R>(use: Effect.Effect<A, E, R>) =>
      use.pipe(Effect.scoped, Effect.provide(process, { local: true }))

    it.live('refuses a duplicate email and keeps nothing of it', () =>
      session(
        Effect.gen(function* () {
          const crm = yield* SqlCrmApi.clientInProcess
          const sql = yield* SqlClient.SqlClient
          yield* crm.CreateContact(contact('c1', 'same@example.com'))
          const refused = yield* crm
            .CreateContact(contact('c2', 'same@example.com'))
            .pipe(Effect.flip)
          expect(refused._tag).toBe('EmailTaken')
          expect(ids(yield* crm.ListStoredContacts({}))).toEqual(['c1'])
          expect(yield* sql`SELECT stream FROM domain_events`).toEqual([{ stream: 'Contact/c1' }])
          expect(yield* sql`SELECT stream FROM domain_receipts`).toHaveLength(1)
          // The refused id is still free, and another workspace may use the email.
          yield* crm.CreateContact(contact('c2'))
          yield* crm.CreateContact(contact('c3', 'same@example.com'), {
            headers: { 'x-workspace': 'w2' },
          })
        }),
      ).pipe(Effect.provide(database)),
    )

    it.live('remembers contacts and receipts after a restart', () =>
      Effect.gen(function* () {
        const create = (commandId: string) =>
          session(
            Effect.gen(function* () {
              const crm = yield* SqlCrmApi.clientInProcess
              return yield* crm.CreateContact(contact('c1'), { commandId })
            }),
          )
        const first = yield* create('request-1')
        expect(yield* create('request-1')).toEqual(first)
        expect((yield* create('request-2').pipe(Effect.flip))._tag).toBe('ContactExists')
        const sql = yield* SqlClient.SqlClient
        expect(yield* sql`SELECT id FROM contacts`).toEqual([{ id: 'c1' }])
      }).pipe(Effect.provide(database)),
    )

    it.live('lets one of ten racing writers win', () =>
      session(
        Effect.gen(function* () {
          const crm = yield* SqlCrmApi.clientInProcess
          const race = (make: (n: number) => ReturnType<typeof contact>) =>
            Effect.forEach(
              Array.from({ length: 10 }, (_, n) => make(n)),
              (input) =>
                crm.CreateContact(input).pipe(
                  Effect.as('created'),
                  Effect.catch((error) => Effect.succeed(error._tag)),
                ),
              { concurrency: 'unbounded' },
            ).pipe(Effect.map((results) => results.sort()))
          const losers = (tag: string) => [...Array(9).fill(tag), 'created'].sort()
          expect(yield* race((n) => contact(`e${n}`, 'same@example.com'))).toEqual(
            losers('EmailTaken'),
          )
          expect(yield* race((n) => contact('same-id', `${n}@example.com`))).toEqual(
            losers('ContactExists'),
          )
        }),
      ).pipe(Effect.provide(database)),
    )
  })
}
