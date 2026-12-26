import * as Domain from '@alchemy.run/domain'
import type { AggregateKit, AggregateStore, Json, SendResult } from '@alchemy.run/domain/Platform'
import { reusedBy, sendResultOf, storedResult } from '@alchemy.run/domain/Platform'
import type { StoredResult } from '@alchemy.run/domain/Platform'
import { Actor, CurrentActor } from '@ta-sdk/core'
import { and, asc, eq, getTableColumns, inArray, isNull, type SQL, sql } from 'drizzle-orm'
import { integer, primaryKey, type SQLiteTable, sqliteTable, text } from 'drizzle-orm/sqlite-core'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import * as Schema from 'effect/Schema'
import * as Stream from 'effect/Stream'
import { Database, type Query } from './database.ts'
import type { BranchRule, Link } from './fields.ts'
import { type Line, type Sight, sightOf } from './reach.ts'
import { andAbove } from './tree.ts'

const json = () => text({ mode: 'json' })

const events = sqliteTable(
  'ta_events',
  {
    stream: text().notNull(),
    seq: integer().notNull(),
    event: json().notNull(),
    envelope: json().notNull(),
  },
  (table) => [primaryKey({ columns: [table.stream, table.seq] })],
)
const receipts = sqliteTable(
  'ta_receipts',
  {
    stream: text().notNull(),
    commandId: text().notNull(),
    result: json().$type<StoredResult>().notNull(),
  },
  (table) => [primaryKey({ columns: [table.stream, table.commandId] })],
)

export const hostTables = [events, receipts]

/**
 * How often a delete refused for a link runs again when no model here explains it.
 * After that, a model this app does not list must be pointing to the record.
 */
const maxUnexplained = 2

/** Each lost race means another writer committed, so this is reached only by a fault. */
const maxAttempts = 100

/** How one model's events become rows, and what a violated rule means to the caller. */
export interface RowMapping {
  readonly table: SQLiteTable & Record<string, any>
  readonly links: ReadonlyArray<Link>
  /** Which link says in which branch a record is, if one does. */
  readonly access: BranchRule | undefined
  readonly isReadable: (field: string) => boolean
  /** What a command decides on, as JSON. `line` is the way up from the record, for a role in a branch. */
  readonly stateOf: (row: Record<string, unknown>, line?: Line) => Json
  readonly rows: (drizzle: Database['Service']['drizzle'], event: Json, sight: Sight) => ReadonlyArray<Query>
  readonly refused: (columns: ReadonlyArray<string>) => Json | undefined
}

/** Additional statements committed with an accepted event. Replayed receipts skip this step. */
export type Projection = (change: {
  readonly model: string
  readonly scope: string
  readonly id: string
  readonly revision: number
  readonly before: unknown
  readonly event: unknown
}) => ReadonlyArray<Query>

type Mappings = ReadonlyMap<string, RowMapping>

const decodeActor = Schema.decodeUnknownSync(Actor)

/**
 * Says which link the database refused, since SQLite does not. Gives nothing
 * when another commit has settled it since, so the write can run again. With
 * `last`, a delete is refused even when no model here points to the record. It answers for a record
 * the caller may not see as for none.
 */
const refusedLink = Effect.fn(function* (
  drizzle: Database['Service']['drizzle'],
  mappings: Mappings,
  name: string,
  sight: Sight,
  event: Record<string, any>,
  last: boolean,
) {
  const exists = (table: RowMapping['table'], column: string, id: string, also?: SQL) =>
    Effect.map(
      drizzle
        .select({ id: table['id'] })
        .from(table)
        .where(and(eq(table['scope'], sight.scope), eq(table[column], id), also))
        .limit(1),
      (rows) => rows.length > 0,
    )
  const { table: own, links, access, isReadable } = mappings.get(name)!
  // It left the caller's branch meanwhile, so the next try answers as for no record, whatever its links are now.
  const mayHaveLeft = sight.within !== undefined && event['fields'] === undefined
  if (mayHaveLeft && !(yield* exists(own, 'id', event['id'], sight.one(own, access)))) return undefined

  const values: Record<string, string> | undefined = event['fields'] ?? event['changes']
  if (values) {
    for (const { field, target, own: isOwn } of links) {
      const id = values[field]
      const isLive = target.recoverable ? isNull(target.table['deletedAt']) : undefined
      if (!id) continue
      const shown = { model: name, ...(isReadable(field) ? { field } : {}) }
      const isSeen = !sight.within || (yield* exists(target.table, 'id', id, sight.linkable(target)))
      // Before the loop, which would tell that a hidden record is below this one.
      if (isSeen && isOwn && (yield* exists(own, 'id', event['id'], inArray(own['id'], andAbove(own, field, id))))) {
        return { _tag: 'UnderItself', ...shown }
      }
      if (isSeen && (yield* exists(target.table, 'id', id, isLive))) continue
      // Its target was deleted or hidden after this record linked to it, so this link is not new.
      if (yield* exists(own, 'id', event['id'], eq(own[field], id))) continue
      return { _tag: 'MissingReference', ...shown }
    }
    return undefined
  }

  const by: Array<string> = []
  let isHidden = false
  for (const [model, { table, links, access }] of mappings) {
    for (const { field, target } of links) {
      if (target.name !== name || by.includes(model)) continue
      if (!(yield* exists(table, field, event['id']))) continue
      const isSeen = !sight.within || (yield* exists(table, field, event['id'], sight.one(table, access)))
      if (isSeen) by.push(model)
      else isHidden = true
    }
  }
  return by.length > 0 || isHidden || last ? { _tag: 'StillReferenced', model: name, by } : undefined
})

const storeAggregate = Effect.fn(function* (
  kit: AggregateKit,
  mapping: RowMapping,
  mappings: Mappings,
  project?: Projection,
) {
  const { drizzle, write } = yield* Database
  const streamOf = (id: string) => `${kit.name}/${id}`

  /**
   * Domain asks for a state and a version. The row is the only copy of the record, and the log
   * counts the versions, also of a record that is gone. One query reads it all, so a commit
   * in between cannot be half seen. D1 allows as many columns in a result as in a table, so
   * the version, the receipt and the way up share the place of the ID.
   */
  const load = (id: string, commandId: string, sight?: Sight) => {
    const stream = streamOf(id)
    const { table, access } = mapping
    const way = sight?.line(table, access)
    const wayToo = way && sql`, json(${way})`
    const { id: _, ...columns } = getTableColumns(table)
    // No model can have an underscore in its name, so none is called this.
    const last = drizzle
      .select({ seq: sql`coalesce(max(${events.seq}), 0)`.as('seq') })
      .from(events)
      .where(eq(events.stream, stream))
      .as('ta_last')
    return Effect.map(
      drizzle
        .select({
          known: sql<string>`json_array(${last.seq}, json(${receipts.result})${wayToo})`,
          row: columns,
        })
        .from(last)
        .leftJoin(receipts, and(eq(receipts.stream, stream), eq(receipts.commandId, commandId)))
        .leftJoin(table, eq(table['id'], id)),
      ([found]) => {
        const { known, row } = found!
        const [version, receipt, line] = JSON.parse(known) as [number, StoredResult | null, Line?]
        return {
          version,
          /** The scope of the record that is there. */
          scope: row ? String(row['scope']) : undefined,
          line,
          state: row ? mapping.stateOf({ ...row, id }, line) : null,
          receipt: receipt ?? undefined,
        }
      },
    )
  }

  const eventsOf = (stream: string) =>
    Effect.map(
      drizzle.select().from(events).where(eq(events.stream, stream)).orderBy(asc(events.seq)),
      (rows) => rows.map(({ event, envelope }) => ({ event, envelope: envelope as never })),
    )

  /**
   * Whether a repeated command may be answered although its record is gone for good. The log still
   * tells its scope, and nothing tells its branch any more. So a role in one hears nothing.
   */
  const mayHear = (sight: Sight, { event }: { readonly event: Json }) =>
    !sight.within && (event as { readonly scope?: string }).scope === sight.scope

  const send: AggregateStore['send'] = (id, command, meta) => {
    const stream = streamOf(id)
    const sight = sightOf(decodeActor(meta.context[CurrentActor.key]))
    // A record in another scope or branch looks the same as one that does not exist.
    const notFound: SendResult = { _tag: 'Rejected', rejection: { _tag: 'NotFound', model: kit.name } }
    const attempt = (left: number): Effect.Effect<SendResult, unknown> =>
      Effect.gen(function* () {
        const { receipt: seen, state, version: from, scope, line } = yield* load(id, meta.commandId, sight)
        // Before the receipt, which holds what the record was when the caller still reached it.
        if (scope !== undefined && !sight.reaches(scope, line)) return notFound
        if (seen) {
          const log = yield* eventsOf(stream)
          if (scope === undefined && log[0] && !mayHear(sight, log[0])) return notFound
          if (reusedBy(seen, meta)) return { _tag: 'Reused', commandId: meta.commandId }
          return sendResultOf(stream, seen, log)
        }
        const decided = yield* kit.handle({ ...meta, id, state, version: from, command, now: Date.now() })
        if (decided._tag === 'Rejected') return decided

        const { version, reply } = decided
        const receipt = storedResult(version, decided.events.length, reply, meta.fingerprint)
        const written = yield* write([
          // The primary key refuses a second writer that decided on the same version.
          ...decided.events.map(({ event, envelope }) =>
            drizzle.insert(events).values({ stream, seq: envelope.seq, event, envelope }).toSQL(),
          ),
          drizzle
            .insert(receipts)
            .values({ stream, commandId: meta.commandId, result: receipt })
            .toSQL(),
          ...decided.events.flatMap(({ event, envelope }) => [
            ...mapping.rows(drizzle, event, sight),
            ...(project?.({
              model: kit.name, scope: sight.scope, id, revision: envelope.seq, before: state, event,
            }) ?? []),
          ]),
        ]).pipe(Effect.result)
        if (written._tag === 'Success') return sendResultOf(stream, receipt, decided.events)

        if (written.failure.foreignKey) {
          for (const { event } of decided.events) {
            const rejection = yield* refusedLink(
              drizzle,
              mappings,
              kit.name,
              sight,
              event as never,
              maxAttempts - left >= maxUnexplained,
            )
            if (rejection) return { _tag: 'Rejected', rejection }
          }
          if (left > 1) return yield* attempt(left - 1)
        }
        const columns = written.failure.unique
        const lostRace = columns?.[0]?.startsWith('ta_')
        if (lostRace && left > 1) return yield* attempt(left - 1)
        const rejection = columns && mapping.refused(columns)
        if (rejection === undefined) return yield* Effect.fail(written.failure)
        return { _tag: 'Rejected', rejection }
      })
    return Effect.orDie(attempt(maxAttempts))
  }

  const unsupported = Effect.die(new Error('@ta-sdk/db does not support scheduled commands yet'))
  const unwatchable = Stream.die(new Error('@ta-sdk/db does not support live reads yet'))
  return {
    send,
    state: (id) => Effect.map(Effect.orDie(load(id, '')), ({ state, version }) => ({ state, version })),
    events: (id) => Effect.orDie(eventsOf(streamOf(id))),
    schedule: () => unsupported,
    unschedule: () => unsupported,
    changes: () => unwatchable,
    tail: () => unwatchable,
  } satisfies AggregateStore
})

/** Hosts every mapped model in the app's database. */
export const databaseHost = (mappings: Mappings, project?: Projection) =>
  Layer.effect(
    Domain.Platform,
    Effect.gen(function* () {
      const below = yield* Domain.Platform
      const database = yield* Database
      return {
        keys: below.keys,
        model: (hosted) =>
          Effect.map(below.model(hosted), (host) => ({
            ...host,
            aggregate: (aggregate, kit) => {
              const mapping = mappings.get(kit.name)
              if (!mapping) return Effect.die(new Error(`No table for ${kit.name}`))
              const store = storeAggregate(kit, mapping, mappings, project)
              return Effect.provideService(store, Database, database)
            },
          })),
      }
    }),
  )
