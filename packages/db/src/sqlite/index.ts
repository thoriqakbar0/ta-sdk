import * as SqliteClient from '@effect/sql-sqlite-node/SqliteClient'
import { Database, writeFailed } from '@ta-sdk/db'
import * as SqliteDrizzle from 'drizzle-orm/effect-sqlite-node'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'

/** SQLite on Node. Commits a write in one transaction. */
export const SQLite = {
  layer: (config: { readonly filename: string }) =>
    Layer.effect(
      Database,
      Effect.gen(function* () {
        const sql = yield* SqliteClient.SqliteClient
        return {
          drizzle: yield* SqliteDrizzle.makeWithDefaults(),
          execute: (statement) =>
            sql.unsafe(statement).pipe(Effect.asVoid, Effect.mapError(writeFailed)),
          read: (query) =>
            sql
              .unsafe<Record<string, unknown>>(query.sql, query.params)
              .pipe(Effect.mapError(writeFailed)),
          write: (queries) =>
            sql
              .withTransaction(
                Effect.forEach(queries, (query) => sql.unsafe(query.sql, query.params), {
                  discard: true,
                }),
              )
              .pipe(Effect.mapError(writeFailed)),
        }
      }),
    ).pipe(Layer.provide(SqliteClient.layer(config))),
}
