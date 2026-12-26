import * as Domain from '@alchemy.run/domain'
import { Access, AccessDenied, CurrentActor, FollowsBranches, InputGrants, NotFound, SharedGrant } from '@ta-sdk/core'
import {
  and,
  asc,
  count,
  eq,
  exists,
  getTableColumns,
  inArray,
  isNotNull,
  isNull,
  lte,
  ne,
  not,
  or,
  type SQL,
  sql,
} from 'drizzle-orm'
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
import type * as Rpc from 'effect/rpc/Rpc'
import * as Schema from 'effect/Schema'
import { type Actions, type ErrorClass, prepareAction, tagOf } from './action.ts'
import { type CheckedAggregate, prepareAggregates } from './aggregate.ts'
import { Database, type Query } from './database.ts'
import {
  Conflict,
  fieldsOf,
  InvalidChange,
  InvalidInput,
  InvalidRecord,
  MissingReference,
  NotUnique,
  StillReferenced,
  SumTooLarge,
  UnderItself,
} from './errors.ts'
import {
  type AnyField,
  type BranchRule,
  datetime,
  type Fields,
  isIdOf,
  isOwnLink,
  type Link,
  prefixOf,
  startOf,
} from './fields.ts'
import type { RowMapping } from './host.ts'
import { defaultPage, maxRelated, PageRequest, past, readCursor, sortKeys, writeCursor } from './page.ts'
import { jsonColumn } from './json.ts'
import { prepareQuery } from './query.ts'
import { type Sight, sightOf } from './reach.ts'
import { andAbove } from './tree.ts'

export const systemFields = ['id', 'scope', 'revision', 'createdAt', 'updatedAt'] as const

/** One record as the caller last read it. Any record a read returned fits. */
export interface Version {
  readonly id: string
  readonly revision: number
}

export const Version = Schema.Struct({ id: Schema.String, revision: Schema.Int })

/** `list` returns at most this many records. Use `paginate` or `stream` for more. */
export const maxList = 1000

interface ListInput {
  readonly read: 'all' | 'first' | 'count' | 'exists' | 'page' | 'aggregate'
  readonly where: ReadonlyArray<readonly [string, unknown]>
  readonly orderBy: ReadonlyArray<readonly [string, 'asc' | 'desc']>
  readonly page: PageRequest
  /** Reads a page of the records whose `field` holds each of these IDs. */
  readonly each?: { readonly field: string; readonly of: ReadonlyArray<string>; readonly limit: number }
  /** What `aggregate` calculates. */
  readonly aggregates?: ReadonlyArray<CheckedAggregate>
}

const makeColumn = {
  json: jsonColumn,
  text: () => text(),
  integer: () => integer(),
  real: () => real(),
  boolean: () => integer({ mode: 'boolean' }),
  instant: () => integer({ mode: 'timestamp_ms' }),
} satisfies Record<AnyField['column'], (field: AnyField) => unknown>

/** An empty nullable field is in the record, as `null`. */
const inRecord = ({ schema, settings }: AnyField) =>
  settings.optional && !settings.nullable ? Schema.optionalKey(schema) : schema

/** Numbers the rows of each parent. The space keeps it apart from every field name. */
const itsPlace = 'its place'
/** How many rows one line in the log names. A read can meet thousands. */
const maxLogged = 50

/** Whether a command works on a record that is there, on a deleted one, or on both. */
type WorksOn = 'live' | 'deleted' | 'both'

/** No record has this ID, so the database refuses a link to it. */
const nowhere = ''

/** What `.access({ within })` means for this model. Throws when the link it names cannot decide. */
const branchRule = (
  name: string,
  fields: Fields,
  table: BranchRule['tree']['table'],
  within: string,
): BranchRule => {
  const at = `${name}.access({ within: '${within}' })`
  const link = `${within}Id`
  const field = fields[link]
  if (!field?.settings.target || field.settings.access === 'private') {
    throw new TypeError(`${at}: ${name} has no link of that name that callers can read.`)
  }
  // A clash would tell somebody with a role in one branch that a hidden record has the value.
  const unique = Object.keys(fields).find((key) => fields[key]!.settings.unique)
  if (unique) {
    throw new TypeError(
      `${at}: ${name}.${unique} is unique in the whole workspace, so a refusal could tell one branch ` +
        'what another one holds. Leave out .unique() or .access().',
    )
  }
  if (isOwnLink(field)) return { link, column: 'id', tree: { table, field: link } }
  const target = field.settings.target as Link['target']
  if (target.access?.column !== 'id') {
    throw new TypeError(
      `${at}: ${target.name} is not a tree that says who sees it. ` +
        `Add .access({ within }) to ${target.name}, with its link to itself.`,
    )
  }
  return { link, column: link, tree: target.access.tree }
}

/** What a model says beside its fields and actions. */
export interface ModelOptions {
  readonly recoverable: boolean
  /** The link that says which branch a record is in, without its `Id`. */
  readonly within?: string | undefined
}

/** Builds everything Domain and the database need to run one model. */
export const define = (
  name: string,
  fields: Fields,
  actions: Actions<any>,
  { recoverable, within }: ModelOptions,
) => {
  // An underscore ends the prefix of an ID, so `Task_line` IDs would pass for `Task` ones.
  if (!/^[A-Za-z][A-Za-z0-9]*$/.test(name)) {
    throw new TypeError(`${name} cannot name a model. Use letters and digits, starting with a letter.`)
  }
  const prefix = prefixOf(name)
  const entries = Object.entries(fields)
  const managed: ReadonlyArray<string> = recoverable ? [...systemFields, 'deletedAt'] : systemFields
  for (const [key, { settings }] of entries) {
    if (managed.includes(key)) {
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
      ...(recoverable ? { deletedAt: integer({ mode: 'timestamp_ms' }) } : {}),
      ...Object.fromEntries(
        entries.map(([key, field]) => {
          const { column, settings } = field
          const made = makeColumn[column](field)
          return [key, settings.optional || settings.nullable ? made : made.notNull()]
        }),
      ),
    },
    (columns: Record<string, any>) => [
      ...entries
        .filter(([, { settings }]) => settings.unique)
        .map(([key, { settings }]) => {
          const values = uniqueIndex(`${prefix}_${key}_unique`).on(columns['scope'], columns[key])
          const onlyLive = recoverable && !settings.includeDeleted
          return onlyLive ? values.where(isNull(columns['deletedAt'])) : values
        }),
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

  const access = within === undefined ? undefined : branchRule(name, fields, table, within)
  const links = entries.flatMap(([field, { settings }]): ReadonlyArray<Link> => {
    const { target } = settings
    if (!target) return []
    if ('table' in target) return [{ field, target, own: false }]
    return [{ field, target: { ...target, table, recoverable, access }, own: true }]
  })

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
    ...(recoverable ? { deletedAt: Schema.NullOr(Schema.Date) } : {}),
    ...Object.fromEntries(readable.map(([key, field]) => [key, inRecord(field)])),
  })
  const defaults = Object.fromEntries(
    entries
      .map(([key, field]) => [key, startOf(field)])
      .filter(([, value]) => value !== undefined),
  )
  const shownKeys = [...managed.filter((key) => key !== 'scope'), ...readable.map(([key]) => key)]
  /** An empty field shows as `null` or not at all. */
  const showsEmpty = (key: string) => key === 'deletedAt' || fields[key]?.settings.nullable
  const toRecord = (row: Record<string, unknown>) =>
    Object.fromEntries(
      shownKeys
        .map((key) => [key, row[key] ?? null] as const)
        .filter(([key, value]) => value !== null || showsEmpty(key)),
    ) as never
  const encodeRecord = Schema.encodeUnknownResult(Schema.toCodecJson(record as unknown as Schema.Codec<unknown>), {
    errors: 'all',
  })
  /** Holds for the same records that can be encoded, and tells it sooner. */
  const fits = Schema.is(record as unknown as Schema.Codec<unknown>)
  /** The caller learns the fields of rows that break the model's rules, and only the log which rows they are. */
  const invalidRecord = Effect.fnUntraced(function* (ids: ReadonlyArray<string>, fields: ReadonlyArray<string>) {
    const more = ids.length > maxLogged ? ` and ${ids.length - maxLogged} more` : ''
    const named = ids.slice(0, maxLogged).join(', ') + more
    yield* Effect.logError(`Rows that do not fit the model ${name} in ${fields.join(', ')}: ${named}`)
    return yield* new InvalidRecord({ model: name, fields })
  })
  /** One row that does not fit fails the whole read. Without it, nobody would notice what is missing. */
  const checkRows = (rows: ReadonlyArray<Record<string, unknown>>) => {
    const misfits = rows.flatMap((row) => {
      const data = toRecord(row)
      if (fits(data)) return []
      const encoded = encodeRecord(data)
      return encoded._tag === 'Success' ? [] : [{ id: String(row['id']), fields: fieldsOf(encoded.failure) }]
    })
    if (misfits.length === 0) return Effect.void
    return invalidRecord(
      misfits.map(({ id }) => id),
      [...new Set(misfits.flatMap(({ fields }) => fields))],
    )
  }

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
  /** The record is gone for good, in any model. */
  const Deleted = Domain.Event(`${name}Deleted`, { id: Schema.String })
  const turn = { id: Schema.String, revision: Schema.Int, at: Schema.Int }
  const SoftDeleted = Domain.Event(`${name}SoftDeleted`, turn)
  const Restored = Domain.Event(`${name}Restored`, turn)
  /** The SDK makes each new ID, so only a clash of two random IDs gives this. */
  const Exists = Domain.Rejection(`${name}Exists`)
  /** Only a model that says which link decides lets a role in one branch read or change it. */
  const followsBranches = access !== undefined
  /** Whether a branch is a record of this model, so that a role can be in one whose place it does not hold. */
  const isTree = access?.column === 'id'
  /**
   * What a write can fail with in the database, given the fields it can fill. `null` breaks no rule,
   * except in the link that decides, for a role in one branch.
   */
  const refusals = (canFill: (key: string) => boolean, canLeaveBranch: boolean) => [
    ...(entries.some(([key, { settings }]) => settings.unique && canFill(key)) ? [NotUnique] : []),
    ...(canLeaveBranch || links.some(({ field }) => canFill(field)) ? [MissingReference] : []),
  ]
  /** A new record has nothing below it yet, so only a change can put one under itself. */
  const changeRefusals = (canFill: (key: string) => boolean, canChange = canFill) => {
    const canMove = access !== undefined && canChange(access.link)
    return [
      ...(canMove && isTree ? [AccessDenied] : []),
      ...refusals(canFill, canMove),
      ...(links.some(({ field, own }) => own && canFill(field)) ? [UnderItself] : []),
    ]
  }
  /** Why a command on a record can stop before it decides anything. */
  const cannotStart = [NotFound, Conflict, InvalidRecord]
  const cannotRemove = isTree ? [...cannotStart, AccessDenied] : cannotStart
  type CommandOptions = Omit<Parameters<typeof Domain.Command>[1], 'middleware'>
  /** A command for `Access` to check, which keeps to the caller's branches as the reads do. */
  const command = (tag: string, options: CommandOptions) =>
    class extends Domain.Command(tag, { ...options, middleware: [Access] }) {
      static override readonly rpc = super.rpc.annotate(FollowsBranches, followsBranches)
    }
  const isEditable = (key: string) => fields[key]?.settings.access === 'editable'
  const Create = command(`Create${name}`, {
    input: { id: Schema.String, fields: input },
    events: [Created],
    // `NotFound` is for a command sent again whose record its caller no longer sees. No app can send one again yet.
    rejects: [Exists, NotFound, ...refusals((key) => isEditable(key) || (defaults[key] ?? null) !== null, followsBranches)],
    reply: record.fields,
  })
  const Update = command(`Update${name}`, {
    input: { ...Version.fields, changes },
    events: [Updated],
    rejects: [...cannotStart, ...changeRefusals(isEditable)],
    reply: record.fields,
  })
  const Delete = command(`Delete${name}`, {
    input: Version.fields,
    events: [recoverable ? SoftDeleted : Deleted],
    // A deleted record that can come back keeps every link to it.
    rejects: [...cannotRemove, ...(recoverable ? [] : [StillReferenced])],
  })
  /** Only a value that its deletion freed can be taken when a record comes back. */
  const canLoseValue = entries.some(([, { settings }]) => settings.unique && !settings.includeDeleted)
  const Restore = command(`Restore${name}`, {
    input: Version.fields,
    events: [Restored],
    rejects: [...cannotRemove, ...(canLoseValue ? [NotUnique] : [])],
    reply: record.fields,
  })
  const ForceDelete = command(`ForceDelete${name}`, {
    input: Version.fields,
    events: [Deleted],
    rejects: [...cannotRemove, StillReferenced],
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
    command(operation, {
      input: { ...Version.fields, input },
      events: [Updated],
      rejects: [
        ...cannotStart,
        ...('to' in changes
          ? changeRefusals((key) => (changes.to[key] ?? null) !== null, (key) => key in changes.to)
          : changeRefusals((key) => 'decidedBy' in changes || changes.fromInput.includes(key))),
        ...('decidedBy' in changes ? [InvalidChange] : []),
        ...errors,
      ],
      reply: record.fields,
    }),
  )
  /**
   * The record a command names, at the revision the caller read. The host has already answered
   * `NotFound` for one in another scope or branch.
   */
  const current = Effect.fn(function* (state: any, command: Version, worksOn: WorksOn = 'live') {
    if (state.misfits) return yield* invalidRecord([command.id], state.misfits)
    if (state.record === null) return yield* new NotFound({ model: name })
    if (recoverable && worksOn !== 'both') {
      const found: WorksOn = state.record.deletedAt === null ? 'live' : 'deleted'
      if (found !== worksOn) return yield* new NotFound({ model: name })
    }
    if (state.record.revision !== command.revision) return yield* new Conflict({ model: name })
    return state.record
  })
  /** Refuses to take a branch from its place, for whoever has the branch and not the record above it. */
  const checkPlace = Effect.fnUntraced(function* (state: any, { _tag, id }: any) {
    if (sightOf(yield* CurrentActor).holdsPlace(id, state.line)) return
    return yield* new AccessDenied({ operation: _tag })
  })
  /** An empty link leads to no branch, so a role in one may not leave the record there. */
  const checkBranch = Effect.fnUntraced(function* (values: Readonly<Record<string, unknown>>) {
    if (!access || (values[access.link] ?? null) !== null || !(yield* CurrentActor).within) return
    return yield* new MissingReference({ model: name, field: access.link })
  })
  const updated = Effect.fn(function* (state: any, command: any, changes: Readonly<Record<string, unknown>>) {
    if (Object.keys(changes).length === 0) return []
    if (access && access.link in changes) {
      const isMove = (changes[access.link] ?? null) !== (state.record[access.link] ?? null)
      if (isMove) {
        yield* checkPlace(state, command)
        yield* checkBranch(changes)
      }
    }
    const { id, revision } = state.record
    const at = DateTime.toEpochMillis(yield* DateTime.now)
    return [new Updated({ id, revision: revision + 1, at, changes })]
  })
  /** The record a command takes away or brings back, once its caller may. */
  const removable = Effect.fnUntraced(function* (state: any, command: any, worksOn?: WorksOn) {
    const found = yield* current(state, command, worksOn)
    yield* checkPlace(state, command)
    return found
  })
  const nextTurn = ({ id, revision }: Version) =>
    Effect.map(DateTime.now, (now) => ({ id, revision: revision + 1, at: DateTime.toEpochMillis(now) }))
  const recovery = recoverable ? [Restore, ForceDelete] : []
  const commands = [Create, Update, Delete, ...recovery, ...actionCommands]
  const Aggregate = Domain.Aggregate(name, {
    id: Schema.String,
    state: Schema.Struct({
      scope: Schema.NullOr(Schema.String),
      record: Schema.NullOr(record),
      /** The fields that break the model's rules. `record` is then `null`. */
      misfits: Schema.optionalKey(Schema.Array(Schema.String)),
      /** The way up from the record, when its caller has a role in a branch. */
      line: Schema.optionalKey(Schema.Array(Schema.String)),
    }),
    initial: { scope: null, record: null },
    commands,
    keyOf: (command: any) => command.id,
    decide: {
      [`Create${name}`]: Effect.fn(function* (_: unknown, command: any, { version }: any) {
        // A deleted record leaves its log, so its ID is never used again.
        if (version > 0) return yield* new Exists()
        const { scope } = sightOf(yield* CurrentActor)
        const at = DateTime.toEpochMillis(yield* DateTime.now)
        const values = { ...structuredClone(defaults), ...command.fields }
        yield* checkBranch(values)
        return [new Created({ id: command.id, scope, at, fields: values })]
      }),
      [`Update${name}`]: Effect.fn(function* (state: any, command: any) {
        yield* current(state, command)
        return yield* updated(state, command, command.changes)
      }),
      [`Delete${name}`]: Effect.fn(function* (state: any, command: any) {
        const found = yield* removable(state, command)
        return [recoverable ? new SoftDeleted(yield* nextTurn(found)) : new Deleted({ id: found.id })]
      }),
      ...(recoverable && {
        [`Restore${name}`]: Effect.fn(function* (state: any, command: any) {
          return [new Restored(yield* nextTurn(yield* removable(state, command, 'deleted')))]
        }),
        [`ForceDelete${name}`]: Effect.fn(function* (state: any, command: any) {
          const { id } = yield* removable(state, command, 'both')
          return [new Deleted({ id })]
        }),
      }),
      ...Object.fromEntries(
        prepared.map(({ operation, change }) => [
          operation,
          Effect.fn(function* (state: any, command: any) {
            const found = yield* current(state, command)
            return yield* updated(state, command, yield* change(found, command.input))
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
      ...(recoverable && {
        [`${name}SoftDeleted`]: ({ scope, record }: any, { revision, at }: any) => ({
          scope,
          record: { ...record, revision, updatedAt: new Date(at), deletedAt: new Date(at) },
        }),
        [`${name}Restored`]: ({ scope, record }: any, { revision, at }: any) => ({
          scope,
          record: { ...record, revision, updatedAt: new Date(at), deletedAt: null },
        }),
      }),
    },
    reply: {
      [`Create${name}`]: (state: any) => state.record,
      [`Update${name}`]: (state: any) => state.record,
      ...(recoverable && { [`Restore${name}`]: (state: any) => state.record }),
      ...Object.fromEntries(prepared.map(({ operation }) => [operation, (state: any) => state.record])),
    },
  } as never) as unknown as Domain.Aggregate.Any

  /** Hides deleted records. A model that is not recoverable has none. */
  const isLive = recoverable ? isNull(table['deletedAt']) : undefined
  const findRejects = [NotFound, InvalidRecord]
  class Find extends Domain.Query(`Find${name}`, {
    input: { id: Schema.String },
    success: record,
    middleware: [Access],
    rejects: findRejects,
  }) {
    static override readonly rpc = (super.rpc as Rpc.Rpc<string>).annotate(FollowsBranches, followsBranches)
  }
  const listRejects = [InvalidInput]
  const page = Schema.Struct({
    items: Schema.Array(record),
    hasMore: Schema.Boolean,
    nextCursor: Schema.NullOr(Schema.String),
  })
  const id = Schema.String.check(Schema.isPattern(isIdOf(prefix)))
  /**
   * One Domain query, and so one grant, for every read of many records. A count or a sum tells
   * no more than the list. `shown` says which of the records the caller sees it reads.
   */
  const readMany = (
    tag: string,
    grant: string,
    named: ReadonlyArray<readonly [string, AnyField]>,
    shown: SQL | undefined,
  ) => {
    const comparable = named.filter(([, field]) => field.settings.type !== 'json')
    const query = prepareQuery(comparable, id, { table, access })
    const aggregates = prepareAggregates(comparable, table, query)
    class List extends Domain.Query(tag, {
      input: {
        read: Schema.Literals(['all', 'first', 'count', 'exists', 'page', 'aggregate']),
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
        aggregates: Schema.optionalKey(aggregates.checked),
      },
      success: Schema.Union([
        Schema.Array(record),
        Schema.Array(Schema.Struct({ of: Schema.String, page })),
        Schema.Int,
        page,
        Schema.Struct({ values: Schema.Array(Schema.Union([Schema.Finite, Schema.String, Schema.Null])) }),
      ]),
      middleware: [Access],
      rejects: [...listRejects, InvalidRecord, SumTooLarge],
    }) {
      static override readonly rpc = (super.rpc as Rpc.Rpc<string>)
        .annotate(SharedGrant, grant)
        .annotate(FollowsBranches, followsBranches)
        // What is in a branch tells about the tree, so it needs the grant that loading its records does.
        .annotate(InputGrants, ({ where, aggregates = [] }: ListInput) =>
          query.treesIn([where, ...aggregates.map((one) => one.where)].flat()).map((of) => `List${of}`),
        )
    }
    const layer = List.toLayer(
      Effect.gen(function* () {
        const { drizzle } = yield* Database
        return Effect.fn(function* ({ read, where, orderBy, page, each, aggregates: asked = [] }: ListInput) {
          const sight = sightOf(yield* CurrentActor)
          const { scope, within } = sight
          const seen = and(sight.rows(table, access), shown)
          const reader = sight.from(drizzle, query.rules, query.walksIn(where))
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
            const source = { model: tag, scope, within, where: conditions, keys }
            return {
              items: items.map(toRecord),
              hasMore,
              nextCursor: hasMore && last ? yield* writeCursor(query.values, source, last) : null,
            }
          })
          if (each) {
            const { field, of, limit } = each
            // Counted like the query that reads on from here, so that one is never refused.
            const filter = query.matching(sight, [...where, [field, { oneOf: of }]], orderBy.length)
            if (typeof filter === 'string') return yield* refuse(filter)
            const place = sql<number>`row_number() over (partition by ${table[field]} order by ${sql.join(query.sorting(orderBy), sql`, `)})`
            // D1 allows as many columns in a result as in a table. Nothing reads the scope, so the number takes its place.
            const { scope: _, ...columns } = getTableColumns(table)
            const ranked = reader
              .select({ ...columns, [itsPlace]: place.as(itsPlace) })
              .from(table)
              .where(and(seen, filter))
              .as('ranked')
            const rows = yield* drizzle
              .select()
              .from(ranked)
              // One more than asked tells whether there is a next page.
              .where(lte(ranked[itsPlace], limit + 1))
              .orderBy(asc(ranked[itsPlace]))
              .pipe(Effect.orDie)
            yield* checkRows(rows.filter((row) => row[itsPlace] <= limit))
            const found = Map.groupBy(rows as Array<Record<string, unknown>>, (row) => String(row[field]))
            return yield* Effect.forEach(found, ([id, rows]) =>
              Effect.map(pageOf(rows, limit, [...where, [field, id]]), (page) => ({ of: id, page })),
            )
          }
          if (read === 'aggregate') {
            const { refused, tooLarge, values } = yield* aggregates.run(drizzle, asked, where, sight, seen)
            if (refused !== undefined) return yield* refuse(refused)
            if (tooLarge !== undefined) return yield* new SumTooLarge({ model: name, field: tooLarge })
            return { values }
          }
          const filter = query.matching(sight, where, read === 'page' ? orderBy.length : 0)
          if (typeof filter === 'string') return yield* refuse(filter)
          const matching = and(seen, filter)
          if (read === 'count') {
            const counted = reader.select({ total: count() }).from(table).where(matching)
            return (yield* counted.pipe(Effect.orDie))[0]?.total ?? 0
          }
          if (read === 'exists') {
            // Reads no more than an ID, so it answers whatever else is in the row.
            const found = yield* reader.select({ id: table['id'] }).from(table).where(matching).limit(1).pipe(Effect.orDie)
            return found.length
          }
          const rows = (from: SQL | undefined, limit: number, skip = 0) =>
            reader
              .select()
              .from(table)
              // Last, because SQLite limits how deep a condition nests and this one is deep.
              .where(and(matching, from))
              .orderBy(...query.sorting(orderBy))
              .limit(limit)
              .offset(skip)
              .pipe(Effect.orDie)
          if (read !== 'page') {
            const found = yield* rows(undefined, read === 'first' ? 1 : maxList)
            yield* checkRows(found)
            return found.map(toRecord)
          }

          const { limit = defaultPage, after, page: number = 1 } = page
          const source = { model: tag, scope, within, where, keys }
          const at = after === undefined ? [] : yield* readCursor(query.values, source, after)
          if (at === undefined) {
            return yield* refuse(
              'after: Not a cursor of this query. Keep the same filter and order, or start without it.',
            )
          }
          const from = after === undefined ? undefined : past(table, keys, at)
          // One more than asked tells whether there is a next page.
          const found = yield* rows(from, limit + 1, (number - 1) * limit)
          yield* checkRows(found.slice(0, limit))
          return yield* pageOf(found, limit, where)
        })
      }),
    )
    return { tag, query, aggregates, List, layer }
  }
  const FindLive = Find.toLayer(
    Effect.gen(function* () {
      const { drizzle } = yield* Database
      return Effect.fn(function* ({ id }: { readonly id: string }) {
        const sight = sightOf(yield* CurrentActor)
        const [row] = yield* drizzle
          .select()
          .from(table)
          .where(and(eq(table['id'], id), sight.one(table, access), isLive))
          .pipe(Effect.orDie)
        // A record in another scope or branch, or a deleted one, looks the same as one that does not exist.
        if (!row) return yield* new NotFound({ model: name })
        yield* checkRows([row])
        return toRecord(row)
      })
    }),
  )
  const live = readMany(`List${name}`, `List${name}`, readable, isLive)
  const deleted = recoverable
    ? readMany(
        `ListDeleted${name}`,
        `Restore${name}`,
        [...readable, ['deletedAt', datetime.readonly()]],
        isNotNull(table['deletedAt']),
      )
    : undefined

  /**
   * Whether a record is no longer the caller's, or no longer theirs to move or remove. A write that depends on what
   * others do asks this again, because the record can leave just before the rest comes true. Whoever has the
   * whole workspace gets `undefined`.
   */
  const hasLeft = (sight: Sight, itsPlace: boolean): SQL | undefined => {
    if (!sight.within || !access) return undefined
    const theirs = itsPlace ? sight.placed(table, access) : sight.one(table, access)
    return theirs && not(theirs)
  }

  /**
   * Fails the whole write if it links to a deleted record, or to one its caller may not see. A foreign
   * key only asks whether the row is there, so this points the link at nothing, which the database then refuses.
   * With `changed`, the record was there before, and one that gets a new link must still be the caller's.
   */
  const refuseUnseen = (
    drizzle: Database['Service']['drizzle'],
    sight: Sight,
    recordId: string,
    values: Readonly<Record<string, unknown>>,
    changed?: (field: string, to: string) => SQL | undefined,
  ): ReadonlyArray<Query> =>
    links.flatMap(({ field, target }) => {
      const to = values[field]
      const canBeHidden = sight.within !== undefined && target.access !== undefined
      const left = changed && hasLeft(sight, field === access?.link)
      if (typeof to !== 'string' || !(target.recoverable || canBeHidden || left)) return []
      const found = (also: SQL | undefined) =>
        exists(
          drizzle
            .select({ id: target.table['id'] })
            .from(target.table)
            .where(and(eq(target.table['scope'], table['scope']), eq(target.table['id'], to), also)),
        )
      const isUnseen = or(
        target.recoverable ? found(isNotNull(target.table['deletedAt'])) : undefined,
        canBeHidden ? not(found(sight.linkable(target))) : undefined,
        left,
      )
      const isRefused = and(eq(table['id'], recordId), changed?.(field, to), isUnseen)
      return [drizzle.update(table).set({ [field]: nowhere }).where(isRefused).toSQL()]
    })

  /** Fails the whole write if a record would end up under itself, in the same way. */
  const refuseLoops = (
    drizzle: Database['Service']['drizzle'],
    recordId: string,
    changes: Readonly<Record<string, unknown>>,
  ): ReadonlyArray<Query> =>
    links.flatMap(({ field, own }) => {
      const to = changes[field]
      if (!own || typeof to !== 'string') return []
      const isUnderItself = and(eq(table['id'], recordId), inArray(table['id'], andAbove(table, field, to)))
      return [drizzle.update(table).set({ [field]: nowhere }).where(isUnderItself).toSQL()]
    })

  /** Fails the whole delete if the record is no longer the caller's to remove, in the same way. */
  const refuseGone = (drizzle: Database['Service']['drizzle'], sight: Sight, recordId: string): ReadonlyArray<Query> => {
    const left = hasLeft(sight, true)
    if (!left || !access) return []
    const isRefused = and(eq(table['id'], recordId), left)
    return [drizzle.update(table).set({ [access.link]: nowhere }).where(isRefused).toSQL()]
  }

  const mapping: RowMapping = {
    stateOf: (row, line) => {
      const encoded = encodeRecord(toRecord(row))
      const place = { scope: row['scope'] as string, ...(line ? { line } : {}) }
      if (encoded._tag === 'Success') return { ...place, record: encoded.success as never }
      return { ...place, record: null, misfits: fieldsOf(encoded.failure) }
    },
    links,
    access,
    isReadable,
    table,
    rows: (drizzle, event, sight) => {
      const { _tag, id, scope, at, revision, ...body } = event as Record<string, any>
      const only = eq(table['id'], id)
      if (_tag === `${name}Deleted`) {
        return [...refuseGone(drizzle, sight, id), drizzle.delete(table).where(only).toSQL()]
      }
      const time = new Date(at)
      if (_tag === `${name}Updated`) {
        const changes = fromJson(body['changes'])
        const row = { ...changes, revision, updatedAt: time }
        return [
          // Before the change, while the row still tells which links are new.
          ...refuseUnseen(drizzle, sight, id, changes, (field, to) =>
            or(isNull(table[field]), ne(table[field], to)),
          ),
          drizzle.update(table).set(row).where(only).toSQL(),
          ...refuseLoops(drizzle, id, changes),
        ]
      }
      if (_tag === `${name}SoftDeleted` || _tag === `${name}Restored`) {
        const deletedAt = _tag === `${name}SoftDeleted` ? time : null
        return [drizzle.update(table).set({ revision, updatedAt: time, deletedAt }).where(only).toSQL()]
      }
      const values = fromJson(body['fields'])
      const row = { ...values, id, scope, revision: 1, createdAt: time, updatedAt: time }
      return [
        drizzle.insert(table).values(row as never).toSQL(),
        ...refuseUnseen(drizzle, sight, id, values),
      ]
    },
    refused: (columns) => {
      const [scope, ...unique] = columns.map((column) => column.replace(`${prefix}.`, ''))
      if (scope !== 'scope') return undefined
      // The names of private fields stay on the server, as their values do.
      const shown = unique.filter(isReadable)
      return { _tag: 'NotUnique', model: name, fields: shown }
    },
  }

  const readableTrees = links.filter(({ field, own }) => own && isReadable(field))

  return {
    name,
    fields,
    prefix,
    links,
    tree: readableTrees.length === 1 ? readableTrees[0]!.field : undefined,
    recoverable,
    access,
    /** The names no field or action may have. */
    managed,
    operations: [
      ...commands.slice(0, 3 + recovery.length).map(({ tag }) => tag),
      ...[`Find${name}`, live.tag],
      ...(deleted ? [deleted.tag] : []),
      ...prepared.map(({ operation }) => operation),
    ],
    /** What its changes are called in the event log. */
    events: ['Created', 'Updated', 'Deleted', ...(recoverable ? ['SoftDeleted', 'Restored'] : [])].map(
      (what) => name + what,
    ),
    table,
    input,
    changes,
    actions: prepared,
    query: live.query,
    aggregates: live.aggregates,
    /** Reads the deleted records of a recoverable model. */
    deleted: deleted && { operation: deleted.tag, query: deleted.query, aggregates: deleted.aggregates },
    /** What the database side of each operation can fail with, by grant. The reads of many records add to it. */
    rejects: new Map<string, ReadonlyArray<Domain.Rejection.Any>>([
      ...commands.map(({ tag, rejects }) => {
        // `AccessDenied` is said of every operation, and no app can cause the others on a create.
        const unsaid = tag === Create.tag ? [AccessDenied, Exists, NotFound] : [AccessDenied]
        return [tag, rejects.filter((error) => !unsaid.includes(error as never))] as const
      }),
      [`Find${name}`, findRejects],
      [live.tag, listRejects],
      ...(deleted ? [[deleted.tag, listRejects] as const] : []),
    ]),
    aggregate: Aggregate,
    queries: [Find, live.List, ...(deleted ? [deleted.List] : [])],
    handlers: [FindLive, live.layer, ...(deleted ? [deleted.layer] : [])],
    mapping,
  }
}

export type Definition = ReturnType<typeof define>
