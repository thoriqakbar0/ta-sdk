import type { EffectDrizzleQueryError } from 'drizzle-orm/effect-core'
import type { QueryEffectHKTBase } from 'drizzle-orm/effect-core/query-effect'
import type { SQLiteEffectDatabase } from 'drizzle-orm/sqlite-core/effect'
import * as Context from 'effect/Context'
import type * as Effect from 'effect/Effect'
import * as Schema from 'effect/Schema'

/** A statement Drizzle built, ready for a driver. */
export interface Query {
  readonly sql: string
  readonly params: ReadonlyArray<unknown>
}

/**
 * Nothing was written. `unique` names the columns of a violated unique rule, as
 * `table.column`. `foreignKey` means a link points nowhere, or a record that
 * others point to was deleted. SQLite does not say which.
 */
export class WriteFailed extends Schema.TaggedError<WriteFailed>()('WriteFailed', {
  unique: Schema.optionalKey(Schema.Array(Schema.String)),
  foreignKey: Schema.optionalKey(Schema.Literal(true)),
  cause: Schema.Defect(),
}) {}

interface QueryKind extends QueryEffectHKTBase {
  readonly error: EffectDrizzleQueryError
  readonly context: never
}

/** What an adapter supplies. The rest of the package knows no driver. */
export class Database extends Context.Service<
  Database,
  {
    /** The most columns a table can have, when that is few enough for a model to reach. */
    readonly maxColumns?: number
    readonly drizzle: Pick<
      SQLiteEffectDatabase<QueryKind, unknown>,
      'select' | 'insert' | 'update' | 'delete' | 'with'
    >
    /** Runs one statement outside any write. Used to create tables. */
    readonly execute: (sql: string) => Effect.Effect<void, WriteFailed>
    /** Read a parameterized query supplied by application code. */
    readonly read: (query: Query) => Effect.Effect<ReadonlyArray<Record<string, unknown>>, WriteFailed>
    /** Runs every statement, or none of them. */
    readonly write: (queries: ReadonlyArray<Query>) => Effect.Effect<void, WriteFailed>
  }
>()('@ta-sdk/db/Database') {}

/** Adapters turn a driver's error into the same `WriteFailed`. */
export const writeFailed = (cause: unknown): WriteFailed => {
  // Drivers nest SQLite's message at different depths, under `cause` or `reason`.
  let at = cause
  while (at instanceof Error) {
    const columns = /UNIQUE constraint failed: ([\w., ]+)/.exec(at.message)?.[1]
    if (columns) return new WriteFailed({ unique: columns.trim().split(', '), cause })
    if (at.message.includes('FOREIGN KEY constraint failed')) {
      return new WriteFailed({ foreignKey: true, cause })
    }
    at = at.cause ?? ('reason' in at ? at.reason : undefined)
  }
  return new WriteFailed({ cause })
}
