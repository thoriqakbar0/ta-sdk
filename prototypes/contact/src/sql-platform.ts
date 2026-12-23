import * as Domain from '@alchemy.run/domain'
import type { AggregateKit, AggregateStore, Json, SendResult } from '@alchemy.run/domain/Platform'
import { reusedBy, sendResultOf, storedResult } from '@alchemy.run/domain/Platform'
import type { StoredEvent, StoredResult } from '@alchemy.run/domain/Platform'
import * as D1Client from '@effect/sql-d1/D1Client'
import * as Context from 'effect/Context'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import * as SqlClient from 'effect/sql/SqlClient'
import type { SqlError } from 'effect/sql/SqlError'
import type { Statement } from 'effect/sql/Statement'
import * as Stream from 'effect/Stream'

export const createPlatformTables = [
  'CREATE TABLE domain_events (stream text, seq integer, event text NOT NULL, envelope text NOT NULL, PRIMARY KEY (stream, seq))',
  'CREATE TABLE domain_state (stream text PRIMARY KEY, version integer NOT NULL, state text NOT NULL)',
  'CREATE TABLE domain_receipts (stream text, commandId text, result text NOT NULL, PRIMARY KEY (stream, commandId))',
]

type Statements = ReadonlyArray<Statement<unknown>>

/** Runs every statement, or none of them. */
export class AtomicWrite extends Context.Service<
  AtomicWrite,
  (statements: Statements) => Effect.Effect<void, SqlError>
>()('prototype/AtomicWrite') {}

export const SqliteAtomicWrite = Layer.effect(
  AtomicWrite,
  Effect.map(SqlClient.SqlClient, (sql) => (statements: Statements) =>
    sql.withTransaction(Effect.forEach(statements, (statement) => statement, { discard: true })),
  ),
)

export const D1AtomicWrite = Layer.effect(
  AtomicWrite,
  Effect.map(D1Client.D1Client, (d1) => (statements: Statements) =>
    Effect.asVoid(d1.batch(statements)),
  ),
)

/** How one aggregate's events become rows, and what a refused row means to the caller. */
export interface RowMapping {
  readonly write: (sql: SqlClient.SqlClient, id: string, event: Json) => Statements
  readonly refused: Readonly<Record<string, Json>>
}

/** The columns of a violated unique constraint, from either driver's nested error. */
const violatedColumns = (error: unknown): string | undefined => {
  for (let at = error; at instanceof Error; at = at.cause ?? (at as { reason?: unknown }).reason) {
    const found = /UNIQUE constraint failed: ([\w., ]+)/.exec(at.message)
    if (found) return found[1]?.trim()
  }
  return undefined
}

const sqlAggregate = Effect.fn(function* (kit: AggregateKit, mapping: RowMapping) {
  const sql = yield* SqlClient.SqlClient
  const atomically = yield* AtomicWrite

  const load = Effect.fn(function* (stream: string) {
    const [row] = yield* sql<{ version: number; state: string }>`
      SELECT version, state FROM domain_state WHERE stream = ${stream}`
    return row
      ? { version: row.version, state: JSON.parse(row.state) as Json }
      : { version: 0, state: null }
  })

  const eventsOf = Effect.fn(function* (stream: string) {
    const rows = yield* sql<{ event: string; envelope: string }>`
      SELECT event, envelope FROM domain_events WHERE stream = ${stream} ORDER BY seq`
    return rows.map(
      (row): StoredEvent => ({ event: JSON.parse(row.event), envelope: JSON.parse(row.envelope) }),
    )
  })

  const send: AggregateStore['send'] = (id, command, meta) => {
    const stream = `${kit.name}/${id}`
    const attempt: Effect.Effect<SendResult, SqlError> = Effect.gen(function* () {
      const [seen] = yield* sql<{ result: string }>`
        SELECT result FROM domain_receipts WHERE stream = ${stream} AND commandId = ${meta.commandId}`
      if (seen) {
        const result = JSON.parse(seen.result) as StoredResult
        if (reusedBy(result, meta)) return { _tag: 'Reused', commandId: meta.commandId }
        return sendResultOf(stream, result, yield* eventsOf(stream))
      }
      const current = yield* load(stream)
      const decided = yield* kit.handle({ ...meta, id, ...current, command, now: Date.now() })
      if (decided._tag === 'Rejected') return decided
      const receipt = storedResult(
        decided.version,
        decided.events.length,
        decided.reply,
        meta.fingerprint,
      )
      // The events' primary key refuses a second writer that decided on the same version.
      const written = yield* atomically([
        ...decided.events.map(
          ({ event, envelope }) => sql`INSERT INTO domain_events VALUES
            (${stream}, ${envelope.seq}, ${JSON.stringify(event)}, ${JSON.stringify(envelope)})`,
        ),
        sql`INSERT INTO domain_state VALUES
          (${stream}, ${decided.version}, ${JSON.stringify(decided.state)})
          ON CONFLICT (stream) DO UPDATE SET version = excluded.version, state = excluded.state`,
        sql`INSERT INTO domain_receipts VALUES
          (${stream}, ${meta.commandId}, ${JSON.stringify(receipt)})`,
        ...decided.events.flatMap(({ event }) => mapping.write(sql, id, event)),
      ]).pipe(Effect.result)
      if (written._tag === 'Success') return sendResultOf(stream, receipt, decided.events)
      const columns = violatedColumns(written.failure)
      if (columns?.startsWith('domain_')) return yield* attempt
      const rejection = columns === undefined ? undefined : mapping.refused[columns]
      if (rejection === undefined) return yield* Effect.fail(written.failure)
      return { _tag: 'Rejected', rejection }
    })
    return Effect.orDie(attempt)
  }

  const unsupported = Effect.die(new Error('The prototype does not schedule commands'))
  return {
    send,
    state: (id) => Effect.orDie(load(`${kit.name}/${id}`)),
    events: (id) => Effect.orDie(eventsOf(`${kit.name}/${id}`)),
    schedule: () => unsupported,
    unschedule: () => unsupported,
    changes: () => Stream.empty,
    tail: () => Stream.empty,
  } satisfies AggregateStore
})

/**
 * Hosts aggregates in the app's database. Everything else in the model stays
 * on the platform below, which a real version would replace too.
 */
export const sqlPlatform = (mappings: Readonly<Record<string, RowMapping>>) =>
  Layer.effect(
    Domain.Platform,
    Effect.gen(function* () {
      const below = yield* Domain.Platform
      const services = yield* Effect.context<SqlClient.SqlClient | AtomicWrite>()
      return {
        keys: below.keys,
        model: (hosted) =>
          Effect.map(below.model(hosted), (host) => ({
            ...host,
            aggregate: (aggregate, kit) => {
              const mapping = mappings[kit.name]
              return mapping
                ? sqlAggregate(kit, mapping).pipe(Effect.provideContext(services))
                : host.aggregate(aggregate, kit)
            },
          })),
      }
    }),
  )
