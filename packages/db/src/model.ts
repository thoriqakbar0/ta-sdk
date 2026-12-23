import * as Domain from '@alchemy.run/domain'
import { Access, type AccessDenied, CurrentActor, NotFound } from '@ta-sdk/core'
import { and, asc, eq } from 'drizzle-orm'
import { integer, type SQLiteTable, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core'
import * as Context from 'effect/Context'
import * as DateTime from 'effect/DateTime'
import * as Effect from 'effect/Effect'
import * as Schema from 'effect/Schema'
import { Database } from './database.ts'
import type { Changes, CreateInput, Fields, PublicRecord } from './fields.ts'
import type { RowMapping } from './host.ts'

const systemFields = ['id', 'scope', 'revision', 'createdAt', 'updatedAt']

/** Another record in the same scope already holds these values. */
export class NotUnique extends Schema.TaggedError<NotUnique>()('NotUnique', {
  model: Schema.String,
  fields: Schema.Array(Schema.String),
}) {}

/** The record changed since the caller read it. Nothing was written. Read it again to retry. */
export class Conflict extends Schema.TaggedError<Conflict>()('Conflict', {
  model: Schema.String,
}) {}

/** One record as the caller last read it. Any record a read returned fits. */
export interface Version {
  readonly id: string
  readonly revision: number
}

const Version = Schema.Struct({ id: Schema.String, revision: Schema.Int })

/** The input does not match the model. `issue` names the field and the rule. */
export class InvalidInput extends Schema.TaggedError<InvalidInput>()('InvalidInput', {
  model: Schema.String,
  issue: Schema.String,
}) {}

/** Runs a named operation through the app's Domain Api, so every call is checked for access. */
export class Operations extends Context.Service<
  Operations,
  { readonly call: (operation: string, input: unknown) => Effect.Effect<any, any> }
>()('@ta-sdk/db/Operations') {}

/** A workspace and a personal owner never share a scope, even with equal IDs. */
const scopeOf = (actor: typeof CurrentActor.Service) =>
  actor.scope === undefined ? `owner:${actor.id}` : `workspace:${actor.scope}`

/** Suffix algorithm is open in SPEC 03.2. */
const newId = (prefix: string) => `${prefix}_${crypto.randomUUID().replaceAll('-', '')}`

const define = (name: string, fields: Fields) => {
  const prefix = name.charAt(0).toLowerCase() + name.slice(1)
  const entries = Object.entries(fields)
  for (const [key, { settings }] of entries) {
    if (systemFields.includes(key)) {
      throw new TypeError(`${name}.${key} is managed by the SDK. Choose another field name.`)
    }
    const suppliedOnCreate = settings.access === 'editable' || settings.default !== undefined
    if (!suppliedOnCreate && !settings.optional) {
      throw new TypeError(
        `${name}.${key} can never be set. Make it editable, or give it a default or optional().`,
      )
    }
  }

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
          const made = column === 'boolean' ? integer({ mode: 'boolean' }) : text()
          return [key, settings.optional ? made : made.notNull()]
        }),
      ),
    },
    (columns: Record<string, any>) =>
      entries
        .filter(([, { settings }]) => settings.unique)
        .map(([key]) => uniqueIndex(`${prefix}_${key}_unique`).on(columns['scope'], columns[key])),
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
  const stored = Schema.Struct(
    Object.fromEntries(
      entries.map(([key, { schema, settings }]) => [
        key,
        settings.optional ? Schema.optionalKey(schema) : schema,
      ]),
    ),
  )
  const readable = entries.filter(([, { settings }]) => settings.access !== 'private')
  const record = Schema.Struct({
    id: Schema.String,
    revision: Schema.Int,
    createdAt: Schema.Date,
    updatedAt: Schema.Date,
    ...Object.fromEntries(
      readable.map(([key, { schema, settings }]) => [
        key,
        settings.optional ? Schema.optionalKey(schema) : schema,
      ]),
    ),
  })
  const defaults = Object.fromEntries(
    entries
      .filter(([, { settings }]) => settings.default !== undefined)
      .map(([key, { settings }]) => [key, settings.default]),
  )
  const toRecord = (row: Record<string, unknown>) =>
    Object.fromEntries(
      ['id', 'revision', 'createdAt', 'updatedAt', ...readable.map(([key]) => key)]
        .filter((key) => row[key] !== null && row[key] !== undefined)
        .map((key) => [key, row[key]]),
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
    changes,
  })
  const Deleted = Domain.Event(`${name}Deleted`, { id: Schema.String })
  const Exists = Domain.Rejection(`${name}Exists`)
  const Create = Domain.Command(`Create${name}`, {
    middleware: [Access],
    input: { id: Schema.String, fields: input },
    events: [Created],
    rejects: [Exists, NotUnique],
    reply: record.fields,
  })
  const Update = Domain.Command(`Update${name}`, {
    middleware: [Access],
    input: { ...Version.fields, changes },
    events: [Updated],
    rejects: [NotFound, Conflict, NotUnique],
    reply: record.fields,
  })
  const Delete = Domain.Command(`Delete${name}`, {
    middleware: [Access],
    input: Version.fields,
    events: [Deleted],
    rejects: [NotFound, Conflict],
  })
  /** The record a command names, if the caller's scope holds it at the revision they read. */
  const current = Effect.fn(function* (state: any, command: Version) {
    const scope = scopeOf(yield* CurrentActor)
    // A record in another scope looks the same as one that does not exist.
    if (state.record === null || state.scope !== scope) return yield* new NotFound({ model: name })
    if (state.record.revision !== command.revision) return yield* new Conflict({ model: name })
    return state.record
  })
  const Aggregate = Domain.Aggregate(name, {
    id: Schema.String,
    // `scope` outlives a deleted record, so its ID is never used again.
    state: Schema.Struct({
      scope: Schema.NullOr(Schema.String),
      record: Schema.NullOr(record),
    }),
    initial: { scope: null, record: null },
    commands: [Create, Update, Delete],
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
        const { id, revision } = yield* current(state, command)
        if (Object.keys(command.changes).length === 0) return []
        const at = DateTime.toEpochMillis(yield* DateTime.now)
        return [new Updated({ id, revision: revision + 1, at, changes: command.changes })]
      }),
      [`Delete${name}`]: Effect.fn(function* (state: any, command: any) {
        const { id } = yield* current(state, command)
        return [new Deleted({ id })]
      }),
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
    },
  } as never) as unknown as Domain.Aggregate.Any

  const Find = Domain.Query(`Find${name}`, {
    input: { id: Schema.String },
    success: record,
    middleware: [Access],
    rejects: [NotFound],
  })
  const List = Domain.Query(`List${name}`, {
    input: {},
    success: Schema.Array(record),
    middleware: [Access],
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
      return Effect.fn(function* () {
        const scope = scopeOf(yield* CurrentActor)
        const rows = yield* drizzle
          .select()
          .from(table)
          .where(eq(table['scope'], scope))
          .orderBy(asc(table['createdAt']), asc(table['id']))
          .limit(maxList)
          .pipe(Effect.orDie)
        return rows.map(toRecord)
      })
    }),
  )

  const mapping: RowMapping = {
    rows: (drizzle, event) => {
      const { _tag, id, scope, at, revision, ...body } = event as Record<string, any>
      const only = eq(table['id'], id)
      if (_tag === `${name}Deleted`) return [drizzle.delete(table).where(only).toSQL()]
      const time = new Date(at)
      if (_tag === `${name}Updated`) {
        const row = { ...body['changes'], revision, updatedAt: time }
        return [drizzle.update(table).set(row).where(only).toSQL()]
      }
      const row = { ...body['fields'], id, scope, revision: 1, createdAt: time, updatedAt: time }
      return [drizzle.insert(table).values(row as never).toSQL()]
    },
    refused: (columns) => {
      const [scope, ...unique] = columns.map((column) => column.replace(`${prefix}.`, ''))
      return scope === 'scope' ? { _tag: 'NotUnique', model: name, fields: unique } : undefined
    },
  }

  return {
    name,
    prefix,
    table,
    input,
    changes,
    aggregate: Aggregate,
    queries: [Find, List],
    handlers: [FindLive, ListLive],
    mapping,
  }
}

/** `list` returns at most this many records, oldest first. Pagination is not built yet. */
export const maxList = 1000

export type Definition = ReturnType<typeof define>

export interface Model<F extends Fields> {
  readonly fields: F
  readonly definition: Definition
  /** Creates a record in the caller's scope. Needs the grant `Create<Model>`. */
  readonly create: (
    input: CreateInput<F>,
  ) => Effect.Effect<PublicRecord<F>, OperationError | InvalidInput | NotUnique, Operations>
  /**
   * Changes the fields given and leaves the rest. Pass the record you read, or
   * its ID with the revision you read. Fails with `Conflict` when the record
   * has changed since. Needs the grant `Update<Model>`.
   */
  readonly update: {
    (record: Version, changes: Changes<F>): UpdateResult<F>
    (id: string, changes: Changes<F>, expected: Pick<Version, 'revision'>): UpdateResult<F>
  }
  /**
   * Deletes a record permanently. Takes the same record or ID and revision as
   * `update`. The event log keeps its past values. Needs the grant `Delete<Model>`.
   */
  readonly delete: {
    (record: Version): DeleteResult
    (id: string, expected: Pick<Version, 'revision'>): DeleteResult
  }
  /** Finds one record in the caller's scope. Needs the grant `Find<Model>`. */
  readonly find: (id: string) => Effect.Effect<PublicRecord<F>, OperationError | NotFound, Operations>
  /** Lists the caller's records, oldest first. Needs the grant `List<Model>`. */
  readonly list: () => Effect.Effect<ReadonlyArray<PublicRecord<F>>, OperationError, Operations>
}

type OperationError = AccessDenied
type WriteError = OperationError | InvalidInput | NotFound | Conflict
type UpdateResult<F extends Fields> = Effect.Effect<
  PublicRecord<F>,
  WriteError | NotUnique,
  Operations
>
type DeleteResult = Effect.Effect<void, WriteError, Operations>

/**
 * Declares a model. The name sets its table, ID prefix and operation names.
 *
 * @experimental
 */
export const model = <const F extends Fields>(name: string, fields: F): Model<F> => {
  const definition = define(name, fields)
  const call = (operation: string, input: unknown) =>
    Effect.flatMap(Operations, (operations) => operations.call(`${operation}${name}`, input))
  const checked = <A>(result: Effect.Effect<A, Schema.SchemaError>) =>
    Effect.mapError(result, (error) => new InvalidInput({ model: name, issue: String(error) }))
  const strict = { onExcessProperty: 'error' } as const
  const decode = Schema.decodeUnknownEffect(definition.input, strict)
  const decodeChanges = Schema.decodeUnknownEffect(definition.changes, strict)
  /** A record carries more than its version, so the rest is dropped here. */
  const decodeVersion = (target: string | Version, expected?: Pick<Version, 'revision'>) =>
    checked(
      Schema.decodeUnknownEffect(Version)(
        typeof target === 'string' ? { id: target, revision: expected?.revision } : target,
      ),
    )
  return {
    fields,
    definition,
    create: (input) =>
      checked(decode(input)).pipe(
        Effect.flatMap((valid) =>
          call('Create', { id: newId(definition.prefix), fields: valid }),
        ),
        Effect.map((receipt) => receipt.reply),
      ),
    update: (target: string | Version, input: Changes<F>, expected?: Pick<Version, 'revision'>) =>
      Effect.gen(function* () {
        const version = yield* decodeVersion(target, expected)
        const changes = yield* checked(decodeChanges(input))
        return (yield* call('Update', { ...version, changes })).reply
      }),
    delete: (target: string | Version, expected?: Pick<Version, 'revision'>) =>
      decodeVersion(target, expected).pipe(
        Effect.flatMap((version) => call('Delete', version)),
        Effect.asVoid,
      ),
    find: (id) => call('Find', { id }),
    list: () => call('List', {}),
  }
}
