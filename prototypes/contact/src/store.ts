import { asc, eq } from 'drizzle-orm'
import * as D1Drizzle from 'drizzle-orm/effect-d1'
import * as SqliteDrizzle from 'drizzle-orm/effect-sqlite-node'
import { sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core'
import * as Context from 'effect/Context'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'

export const contacts = sqliteTable(
  'contacts',
  {
    id: text().primaryKey(),
    workspaceId: text().notNull(),
    name: text().notNull(),
    email: text().notNull(),
  },
  (table) => [uniqueIndex('contacts_workspace_email').on(table.workspaceId, table.email)],
)

export const createTable = [
  'CREATE TABLE contacts (id text PRIMARY KEY, workspaceId text NOT NULL, name text NOT NULL, email text NOT NULL)',
  'CREATE UNIQUE INDEX contacts_workspace_email ON contacts (workspaceId, email)',
]

type Row = typeof contacts.$inferSelect

export class ContactStore extends Context.Service<
  ContactStore,
  {
    readonly insert: (rows: ReadonlyArray<Row>) => Effect.Effect<void>
    readonly list: (workspaceId: string) => Effect.Effect<ReadonlyArray<Row>>
  }
>()('prototype/ContactStore') {}

type Database = Pick<
  Effect.Success<ReturnType<typeof SqliteDrizzle.makeWithDefaults>>,
  'insert' | 'select'
>

const makeStore = (db: Database): ContactStore['Service'] => ({
  // A projection runs at least once per event, so a repeat must change nothing.
  insert: (rows) =>
    db.insert(contacts).values([...rows]).onConflictDoNothing({ target: contacts.id }).pipe(
      Effect.asVoid,
      Effect.orDie,
    ),
  list: (workspaceId) =>
    db.select().from(contacts).where(eq(contacts.workspaceId, workspaceId))
      .orderBy(asc(contacts.id)).pipe(Effect.orDie),
})

export const SqliteStore = Layer.effect(
  ContactStore,
  Effect.map(SqliteDrizzle.makeWithDefaults(), makeStore),
)
export const D1Store = Layer.effect(
  ContactStore,
  Effect.map(D1Drizzle.makeWithDefaults({}), makeStore),
)
