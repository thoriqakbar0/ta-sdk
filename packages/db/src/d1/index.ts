import * as D1Client from '@effect/sql-d1/D1Client'
import { Database, writeFailed } from '@ta-sdk/db'
import * as D1Drizzle from 'drizzle-orm/effect-d1'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'

/** Cloudflare D1. Commits a write in one batch, since D1 has no open transactions. */
export const D1 = {
  layer: (binding: D1Client.D1ClientConfig['db']) =>
    Layer.effect(
      Database,
      Effect.gen(function* () {
        const d1 = yield* D1Client.D1Client
        return {
          maxColumns: 100,
          drizzle: yield* D1Drizzle.makeWithDefaults({}),
          execute: (statement) =>
            d1.unsafe(statement).pipe(Effect.asVoid, Effect.mapError(writeFailed)),
          read: (query) =>
            d1
              .unsafe<Record<string, unknown>>(query.sql, query.params)
              .pipe(Effect.mapError(writeFailed)),
          write: (queries) =>
            d1
              .batch(queries.map((query) => d1.unsafe(query.sql, query.params)))
              .pipe(Effect.asVoid, Effect.mapError(writeFailed)),
        }
      }),
    ).pipe(Layer.provide(D1Client.layer({ db: binding }))),
}
