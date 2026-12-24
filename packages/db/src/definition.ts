import * as Domain from '@alchemy.run/domain'
import { Access, CurrentActor, NotFound } from '@ta-sdk/core'
import { and, asc, count, eq, getTableColumns, lte, type SQL, sql } from 'drizzle-orm'
import {
  foreignKey,
  index,
  integer,
  real,
  type SQLiteTable,
  sqliteTable,
  text,
  uniqueIndex,
} from 'drizzle-orm/sqlite-core'
import * as DateTime from 'effect/DateTime'
import * as Effect from 'effect/Effect'
import * as Schema from 'effect/Schema'
import { type Actions, type ErrorClass, prepareAction, tagOf } from './action.ts'
import { Database } from './database.ts'
import {
  Conflict,
  InvalidChange,
  InvalidInput,
  MissingReference,
  NotUnique,
  StillReferenced,
} from './errors.ts'
import { type AnyField, type Fields, isIdOf, startOf, type Target } from './fields.ts'
import type { RowMapping } from './host.ts'
import { defaultPage, PageRequest, past, readCursor, sortKeys, writeCursor } from './page.ts'
import { prepareQuery } from './query.ts'
import { maxRelated } from './related.ts'

export const systemFields = ['id', 'scope', 'revision', 'createdAt', 'updatedAt'] as const

/** One record as the caller last read it. Any record a read returned fits. */
export interface Version {
  readonly id: string
  readonly revision: number
}

export const Version = Schema.Struct({ id: Schema.String, revision: Schema.Int })

/** `list` returns at most this many records. Use `paginate` or `stream` for more. */
export const maxList = 1000

/** A workspace and a personal owner never share a scope, even with equal IDs. */
const scopeOf = (actor: typeof CurrentActor.Service) =>
  actor.scope === undefined ? `owner:${actor.id}` : `workspace:${actor.scope}`

interface ListInput {
  readonly read: 'all' | 'first' | 'count' | 'page'
  readonly where: ReadonlyArray<readonly [string, unknown]>
  readonly orderBy: ReadonlyArray<readonly [string, 'asc' | 'desc']>
  readonly page: PageRequest
  /** Reads a page of the records whose `field` holds each of these IDs. */
  readonly each?: { readonly field: string; readonly of: ReadonlyArray<string>; readonly limit: number }
}

/** A field that points to another model. */
export interface Link {
  readonly field: string
  readonly target: Target
}

const makeColumn = {
  text: () => text(),
  integer: () => integer(),
  real: () => real(),
  boolean: () => integer({ mode: 'boolean' }),
  instant: () => integer({ mode: 'timestamp_ms' }),
} satisfies Record<AnyField['column'], () => unknown>

/** An empty nullable field is in the record, as `null`. */
const inRecord = ({ schema, settings }: AnyField) =>
  settings.optional && !settings.nullable ? Schema.optionalKey(schema) : schema

/** Numbers the rows of each parent. The space keeps it apart from every field name. */
const itsPlace = 'its place'

/** Builds everything Domain and the database need to run one model. */
export const define = (name: string, fields: Fields, actions: Actions<any> = {}) => {
  // An underscore ends the prefix of an ID, so `Task_line` IDs would pass for `Task` ones.
  if (!/^[A-Za-z][A-Za-z0-9]*$/.test(name)) {
    throw new TypeError(`${name} cannot name a model. Use letters and digits, starting with a letter.`)
  }
  const prefix = name.charAt(0).toLowerCase() + name.slice(1)
  const entries = Object.entries(fields)
  for (const [key, { settings }] of entries) {
    if (systemFields.some((field) => field === key)) {
      throw new TypeError(`${name}.${key} is managed by the SDK. Choose another field name.`)
    }
    const suppliedOnCreate = settings.access === 'editable' || settings.default !== undefined
    if (!suppliedOnCreate && !settings.optional) {
      throw new TypeError(
        `${name}.${key} can never be set. Make it editable, or give it a default or optional().`,
      )
    }
  }

  const links: ReadonlyArray<Link> = entries.flatMap(([field, { settings }]) =>
    settings.target ? [{ field, target: settings.target }] : [],
  )
  const table: SQLiteTable & Record<string, any> = sqliteTable(
    prefix,
    {
      id: text().primaryKey(),
      scope: text().notNull(),
      revision: integer().notNull(),
      createdAt: integer({ mode: 'timestamp_ms' }).notNull(),
      updatedAt: integer({ mode: 'timestamp_ms' }).notNull(),
      ...Object.fromEntries(
        entries.map(([key, { column, settings }]) => {
          const made = makeColumn[column]()
          return [key, settings.optional || settings.nullable ? made : made.notNull()]
        }),
      ),
    },
    (columns: Record<string, any>) => [
      ...entries
        .filter(([, { settings }]) => settings.unique)
        .map(([key]) => uniqueIndex(`${prefix}_${key}_unique`).on(columns['scope'], columns[key])),
      // Lets other tables point to a record together with its scope.
      uniqueIndex(`${prefix}_id_unique`).on(columns['scope'], columns['id']),
      ...links.flatMap(({ field, target }) => [
        // Both columns must match, so a link cannot cross into another scope.
        foreignKey({
          columns: [columns['scope'], columns[field]],
          foreignColumns: [target.table['scope'], target.table['id']],
        }).onDelete('restrict'),
        index(`${prefix}_${field}_index`).on(columns['scope'], columns[field]),
      ]),
    ],
  )

  const input = Schema.Struct(
    Object.fromEntries(
      entries
        .filter(([, { settings }]) => settings.access === 'editable')
        .map(([key, { schema, settings }]) => [
          key,
          settings.optional || settings.default !== undefined ? Schema.optionalKey(schema) : schema,
        ]),
    ),
  )
  const changes = Schema.Struct(
    Object.fromEntries(
      entries
        .filter(([, { settings }]) => settings.access === 'editable')
        .map(([key, { schema }]) => [key, Schema.optionalKey(schema)]),
    ),
  )
  const patch = Schema.Struct(
    Object.fromEntries(entries.map(([key, { schema }]) => [key, Schema.optionalKey(schema)])),
  )
  /** Events reach the row mapping as JSON, where an instant is text. */
  const fromJson = Schema.decodeUnknownSync(Schema.toCodecJson(patch))
  const stored = Schema.Struct(
    Object.fromEntries(entries.map(([key, field]) => [key, inRecord(field)])),
  )
  const readable = entries.filter(([, { settings }]) => settings.access !== 'private')
  const isReadable = (key: string) => readable.some(([field]) => field === key)
  const record = Schema.Struct({
    id: Schema.String,
    revision: Schema.Int,
    createdAt: Schema.Date,
    updatedAt: Schema.Date,
    ...Object.fromEntries(readable.map(([key, field]) => [key, inRecord(field)])),
  })
  const defaults = Object.fromEntries(
    entries
      .map(([key, field]) => [key, startOf(field)])
      .filter(([, value]) => value !== undefined),
  )
  const toRecord = (row: Record<string, unknown>) =>
    Object.fromEntries(
      ['id', 'revision', 'createdAt', 'updatedAt', ...readable.map(([key]) => key)]
        .map((key) => [key, row[key] ?? null] as const)
        .filter(([key, value]) => value !== null || fields[key]?.settings.nullable),
    ) as never

  const Created = Domain.Event(`${name}Created`, {
    id: Schema.String,
    scope: Schema.String,
    at: Schema.Int,
    fields: stored,
  })
  const Updated = Domain.Event(`${name}Updated`, {
    id: Schema.String,
    revision: Schema.Int,
    at: Schema.Int,
    changes: patch,
  })
  const Deleted = Domain.Event(`${name}Deleted`, { id: Schema.String })
  /** The SDK makes each new ID, so only a clash of two random IDs gives this. */
  const Exists = Domain.Rejection(`${name}Exists`)
  /** What a write can fail with in the database, given the fields it can fill. `null` breaks no rule. */
  const refusals = (canFill: (key: string) => boolean) => [
    ...(entries.some(([key, { settings }]) => settings.unique && canFill(key)) ? [NotUnique] : []),
    ...(links.some(({ field }) => canFill(field)) ? [MissingReference] : []),
  ]
  const isEditable = (key: string) => fields[key]?.settings.access === 'editable'
  const Create = Domain.Command(`Create${name}`, {
    middleware: [Access],
    input: { id: Schema.String, fields: input },
    events: [Created],
    rejects: [Exists, ...refusals((key) => isEditable(key) || (defaults[key] ?? null) !== null)],
    reply: record.fields,
  })
  const Update = Domain.Command(`Update${name}`, {
    middleware: [Access],
    input: { ...Version.fields, changes },
    events: [Updated],
    rejects: [NotFound, Conflict, ...refusals(isEditable)],
    reply: record.fields,
  })
  const Delete = Domain.Command(`Delete${name}`, {
    middleware: [Access],
    input: Version.fields,
    events: [Deleted],
    rejects: [NotFound, Conflict, StillReferenced],
  })
  const prepared = Object.entries(actions).map(([key, action]) =>
    prepareAction(name, fields, patch, key, action),
  )
  // Domain keeps one class per code in a model, so a second would come back as the first.
  const byCode = new Map<string, ErrorClass>()
  for (const { key, errors } of prepared) {
    for (const error of errors) {
      const code = tagOf(error)
      if ((byCode.get(code) ?? error) !== error) {
        throw new TypeError(`${name}.${key} lists a second error named ${code}. Share one, or rename it.`)
      }
      byCode.set(code, error)
    }
  }
  const actionCommands = prepared.map(({ operation, input, errors, changes }) =>
    Domain.Command(operation, {
      middleware: [Access],
      input: { ...Version.fields, input },
      events: [Updated],
      rejects: [
        NotFound,
        Conflict,
        ...refusals((key) => {
          if ('to' in changes) return (changes.to[key] ?? null) !== null
          return 'decidedBy' in changes || changes.fromInput.includes(key)
        }),
        ...('decidedBy' in changes ? [InvalidChange] : []),
        ...errors,
      ],
      reply: record.fields,
    }),
  )
  /** The record a command names, if the caller's scope holds it at the revision they read. */
  const current = Effect.fn(function* (state: any, command: Version) {
    const scope = scopeOf(yield* CurrentActor)
    // A record in another scope looks the same as one that does not exist.
    if (state.record === null || state.scope !== scope) return yield* new NotFound({ model: name })
    if (state.record.revision !== command.revision) return yield* new Conflict({ model: name })
    return state.record
  })
  const updated = Effect.fn(function* ({ id, revision }: Version, changes: Readonly<Record<string, unknown>>) {
    if (Object.keys(changes).length === 0) return []
    const at = DateTime.toEpochMillis(yield* DateTime.now)
    return [new Updated({ id, revision: revision + 1, at, changes })]
  })
  const commands = [Create, Update, Delete, ...actionCommands]
  const Aggregate = Domain.Aggregate(name, {
    id: Schema.String,
    // `scope` outlives a deleted record, so its ID is never used again.
    state: Schema.Struct({
      scope: Schema.NullOr(Schema.String),
      record: Schema.NullOr(record),
    }),
    initial: { scope: null, record: null },
    commands,
    keyOf: (command: any) => command.id,
    decide: {
      [`Create${name}`]: Effect.fn(function* (state: any, command: any) {
        if (state.scope !== null) return yield* new Exists()
        const scope = scopeOf(yield* CurrentActor)
        const at = DateTime.toEpochMillis(yield* DateTime.now)
        const values = { ...defaults, ...command.fields }
        return [new Created({ id: command.id, scope, at, fields: values })]
      }),
      [`Update${name}`]: Effect.fn(function* (state: any, command: any) {
        return yield* updated(yield* current(state, command), command.changes)
      }),
      [`Delete${name}`]: Effect.fn(function* (state: any, command: any) {
        const { id } = yield* current(state, command)
        return [new Deleted({ id })]
      }),
      ...Object.fromEntries(
        prepared.map(({ operation, change }) => [
          operation,
          Effect.fn(function* (state: any, command: any) {
            const found = yield* current(state, command)
            return yield* updated(found, yield* change(found, command.input))
          }),
        ]),
      ),
    },
    evolve: {
      [`${name}Created`]: (_: unknown, { id, scope, at, fields }: any) => ({
        scope,
        record: toRecord({
          ...fields,
          id,
          revision: 1,
          createdAt: new Date(at),
          updatedAt: new Date(at),
        }),
      }),
      [`${name}Updated`]: (state: any, { revision, at, changes }: any) => ({
        scope: state.scope,
        record: toRecord({ ...state.record, ...changes, revision, updatedAt: new Date(at) }),
      }),
      [`${name}Deleted`]: (state: any) => ({ scope: state.scope, record: null }),
    },
    reply: {
      [`Create${name}`]: (state: any) => state.record,
      [`Update${name}`]: (state: any) => state.record,
      ...Object.fromEntries(prepared.map(({ operation }) => [operation, (state: any) => state.record])),
    },
  } as never) as unknown as Domain.Aggregate.Any

  const findRejects = [NotFound]
  const Find = Domain.Query(`Find${name}`, {
    input: { id: Schema.String },
    success: record,
    middleware: [Access],
    rejects: findRejects,
  })
  const query = prepareQuery(readable, Schema.String.check(Schema.isPattern(isIdOf(prefix))), table)
  const listRejects = [InvalidInput]
  const page = Schema.Struct({
    items: Schema.Array(record),
    hasMore: Schema.Boolean,
    nextCursor: Schema.NullOr(Schema.String),
  })
  /** One query, and so one grant, for every read of many records. A count tells no more than the list. */
  const List = Domain.Query(`List${name}`, {
    input: {
      read: Schema.Literals(['all', 'first', 'count', 'page']),
      where: query.conditions,
      orderBy: query.order,
      page: PageRequest,
      each: Schema.optionalKey(
        Schema.Struct({
          field: Schema.Literals(['id', ...links.map(({ field }) => field).filter(isReadable)]),
          of: Schema.Array(Schema.String),
          limit: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: maxRelated })),
        }),
      ),
    },
    success: Schema.Union([
      Schema.Array(record),
      Schema.Array(Schema.Struct({ of: Schema.String, page })),
      Schema.Int,
      page,
    ]),
    middleware: [Access],
    rejects: listRejects,
  })
  const FindLive = Find.toLayer(
    Effect.gen(function* () {
      const { drizzle } = yield* Database
      return Effect.fn(function* ({ id }: { readonly id: string }) {
        const scope = scopeOf(yield* CurrentActor)
        const [row] = yield* drizzle
          .select()
          .from(table)
          .where(and(eq(table['id'], id), eq(table['scope'], scope)))
          .pipe(Effect.orDie)
        // A record in another scope looks the same as one that does not exist.
        if (!row) return yield* new NotFound({ model: name })
        return toRecord(row)
      })
    }),
  )
  const ListLive = List.toLayer(
    Effect.gen(function* () {
      const { drizzle } = yield* Database
      return Effect.fn(function* ({ read, where, orderBy, page, each }: ListInput) {
        const scope = scopeOf(yield* CurrentActor)
        const refuse = (issue: string) => new InvalidInput({ model: name, issue })
        const keys = sortKeys(orderBy)
        /** The first `limit` of the rows found, with a cursor when there are more. */
        const pageOf = Effect.fnUntraced(function* (
          found: ReadonlyArray<Record<string, unknown>>,
          limit: number,
          conditions: ListInput['where'],
        ) {
          const items = found.slice(0, limit)
          const last = items.at(-1)
          const hasMore = found.length > limit
          const source = { model: name, scope, where: conditions, keys }
          return {
            items: items.map(toRecord),
            hasMore,
            nextCursor: hasMore && last ? yield* writeCursor(query.values, source, last) : null,
          }
        })
        if (each) {
          const { field, of, limit } = each
          // Counted like the query that reads on from here, so that one is never refused.
          const filter = query.matching([...where, [field, { oneOf: of }]], orderBy.length)
          if (typeof filter === 'string') return yield* refuse(filter)
          const place = sql<number>`row_number() over (partition by ${table[field]} order by ${sql.join(query.sorting(orderBy), sql`, `)})`
          const ranked = drizzle
            .select({ ...getTableColumns(table), [itsPlace]: place.as(itsPlace) })
            .from(table)
            .where(and(eq(table['scope'], scope), filter))
            .as('ranked')
          const rows = yield* drizzle
            .select()
            .from(ranked)
            // One more than asked tells whether there is a next page.
            .where(lte(ranked[itsPlace], limit + 1))
            .orderBy(asc(ranked[itsPlace]))
            .pipe(Effect.orDie)
          const found = Map.groupBy(rows as Array<Record<string, unknown>>, (row) => String(row[field]))
          return yield* Effect.forEach(found, ([id, rows]) =>
            Effect.map(pageOf(rows, limit, [...where, [field, id]]), (page) => ({ of: id, page })),
          )
        }
        const filter = query.matching(where, read === 'page' ? orderBy.length : 0)
        if (typeof filter === 'string') return yield* refuse(filter)
        const matching = and(eq(table['scope'], scope), filter)
        if (read === 'count') {
          const counted = drizzle.select({ total: count() }).from(table).where(matching)
          return (yield* counted.pipe(Effect.orDie))[0]?.total ?? 0
        }
        const rows = (from: SQL | undefined, limit: number, skip = 0) =>
          drizzle
            .select()
            .from(table)
            // Last, because SQLite limits how deep a condition nests and this one is deep.
            .where(and(matching, from))
            .orderBy(...query.sorting(orderBy))
            .limit(limit)
            .offset(skip)
            .pipe(Effect.orDie)
        if (read !== 'page') {
          return (yield* rows(undefined, read === 'first' ? 1 : maxList)).map(toRecord)
        }

        const { limit = defaultPage, after, page: number = 1 } = page
        const source = { model: name, scope, where, keys }
        const at = after === undefined ? [] : yield* readCursor(query.values, source, after)
        if (at === undefined) {
          return yield* refuse(
            'after: Not a cursor of this query. Keep the same filter and order, or start without it.',
          )
        }
        const from = after === undefined ? undefined : past(table, keys, at)
        // One more than asked tells whether there is a next page.
        const found = yield* rows(from, limit + 1, (number - 1) * limit)
        return yield* pageOf(found, limit, where)
      })
    }),
  )

  const mapping: RowMapping = {
    links,
    isReadable,
    table,
    rows: (drizzle, event) => {
      const { _tag, id, scope, at, revision, ...body } = event as Record<string, any>
      const only = eq(table['id'], id)
      if (_tag === `${name}Deleted`) return [drizzle.delete(table).where(only).toSQL()]
      const time = new Date(at)
      if (_tag === `${name}Updated`) {
        const row = { ...fromJson(body['changes']), revision, updatedAt: time }
        return [drizzle.update(table).set(row).where(only).toSQL()]
      }
      const row = { ...fromJson(body['fields']), id, scope, revision: 1, createdAt: time, updatedAt: time }
      return [drizzle.insert(table).values(row as never).toSQL()]
    },
    refused: (columns) => {
      const [scope, ...unique] = columns.map((column) => column.replace(`${prefix}.`, ''))
      if (scope !== 'scope') return undefined
      // The names of private fields stay on the server, as their values do.
      const shown = unique.filter(isReadable)
      return { _tag: 'NotUnique', model: name, fields: shown }
    },
  }

  return {
    name,
    fields,
    prefix,
    links,
    operations: [
      ...['Create', 'Update', 'Delete', 'Find', 'List'].map((verb) => `${verb}${name}`),
      ...prepared.map(({ operation }) => operation),
    ],
    table,
    input,
    changes,
    actions: prepared,
    query,
    /** What the database side of each operation can fail with, by grant. */
    rejects: new Map<string, ReadonlyArray<Domain.Rejection.Any>>([
      ...commands.map(
        ({ tag, rejects }) => [tag, rejects.filter((error) => error !== Exists)] as const,
      ),
      [`Find${name}`, findRejects],
      [`List${name}`, listRejects],
    ]),
    aggregate: Aggregate,
    queries: [Find, List],
    handlers: [FindLive, ListLive],
    mapping,
  }
}

export type Definition = ReturnType<typeof define>
