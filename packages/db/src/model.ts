import * as Domain from '@alchemy.run/domain'
import { Access, CurrentActor, NotFound } from '@ta-sdk/core'
import { and, asc, eq } from 'drizzle-orm'
import { integer, type SQLiteTable, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core'
import * as Context from 'effect/Context'
import * as DateTime from 'effect/DateTime'
import * as Effect from 'effect/Effect'
import * as Schema from 'effect/Schema'
import { Database } from './database.ts'
import type { CreateInput, Fields, PublicRecord } from './fields.ts'
import type { RowMapping } from './host.ts'

const systemFields = ['id', 'scope', 'revision', 'createdAt', 'updatedAt']

/** Another record in the same scope already holds these values. */
export class NotUnique extends Schema.TaggedError<NotUnique>()('NotUnique', {
  model: Schema.String,
  fields: Schema.Array(Schema.String),
}) {}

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
  const Exists = Domain.Rejection(`${name}Exists`)
  const Create = Domain.Command(`Create${name}`, {
    middleware: [Access],
    input: { id: Schema.String, fields: input },
    events: [Created],
    rejects: [Exists, NotUnique],
    reply: record.fields,
  })
  const Aggregate = Domain.Aggregate(name, {
    id: Schema.String,
    state: Schema.Struct({ record: Schema.NullOr(record) }),
    initial: { record: null },
    commands: [Create],
    keyOf: (command: any) => command.id,
    decide: {
      [`Create${name}`]: Effect.fn(function* (state: any, command: any) {
        if (state.record !== null) return yield* new Exists()
        const scope = scopeOf(yield* CurrentActor)
        const at = DateTime.toEpochMillis(yield* DateTime.now)
        const values = { ...defaults, ...command.fields }
        return [new Created({ id: command.id, scope, at, fields: values })]
      }),
    },
    evolve: {
      [`${name}Created`]: (_: unknown, { id, at, fields }: any) => ({
        record: toRecord({
          ...fields,
          id,
          revision: 1,
          createdAt: new Date(at),
          updatedAt: new Date(at),
        }),
      }),
    },
    reply: { [`Create${name}`]: (state: any) => state.record },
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
      const { id, scope, at, fields: values } = event as Record<string, any>
      const time = new Date(at)
      const row = { ...values, id, scope, revision: 1, createdAt: time, updatedAt: time }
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
  /** Finds one record in the caller's scope. Needs the grant `Find<Model>`. */
  readonly find: (id: string) => Effect.Effect<PublicRecord<F>, OperationError | NotFound, Operations>
  /** Lists the caller's records, oldest first. Needs the grant `List<Model>`. */
  readonly list: () => Effect.Effect<ReadonlyArray<PublicRecord<F>>, OperationError, Operations>
}

type OperationError = import('@ta-sdk/core').AccessDenied

/**
 * Declares a model. The name sets its table, ID prefix and operation names.
 *
 * @experimental
 */
export const model = <const F extends Fields>(name: string, fields: F): Model<F> => {
  const definition = define(name, fields)
  const call = (operation: string, input: unknown) =>
    Effect.flatMap(Operations, (operations) => operations.call(`${operation}${name}`, input))
  const decode = Schema.decodeUnknownEffect(definition.input, { onExcessProperty: 'error' })
  return {
    fields,
    definition,
    create: (input) =>
      decode(input).pipe(
        Effect.mapError((error) => new InvalidInput({ model: name, issue: String(error) })),
        Effect.flatMap((valid) =>
          call('Create', { id: newId(definition.prefix), fields: valid }),
        ),
        Effect.map((receipt) => receipt.reply),
      ),
    find: (id) => call('Find', { id }),
    list: () => call('List', {}),
  }
}
