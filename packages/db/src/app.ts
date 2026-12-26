import * as Domain from '@alchemy.run/domain'
import { type AccessEvidence, AccessLive, RequestHeaders } from '@ta-sdk/core'
import { getTableColumns } from 'drizzle-orm'
import type { SQLiteTable } from 'drizzle-orm/sqlite-core'
import { getTableConfig } from 'drizzle-orm/sqlite-core'
import { SQLiteDialect } from 'drizzle-orm/sqlite-core/dialect'
import * as Effect from 'effect/Effect'
import * as Headers from 'effect/http/Headers'
import * as Layer from 'effect/Layer'
import * as RpcClient from 'effect/rpc/RpcClient'
import { Database } from './database.ts'
import type { Definition } from './definition.ts'
import { databaseHost, hostTables, type Projection } from './host.ts'
import type { AnyModel } from './model.ts'
import { Operations } from './operations.ts'

/** The models as the database needs them. Throws for one that says what only recovery gives a meaning. */
const definitionsOf = (list: ReadonlyArray<AnyModel>): ReadonlyArray<Definition> =>
  list.map(({ definition }) => {
    const { name, fields, recoverable } = definition
    const kept = Object.keys(fields).find((key) => fields[key]!.settings.includeDeleted)
    if (kept && !recoverable) {
      throw new TypeError(
        `${name}.${kept} is unique with includeDeleted, but ${name} keeps no deleted records. ` +
          'Add .recoverable() to the model, or remove includeDeleted.',
      )
    }
    return definition
  })

/** Stops for a model that is too wide for this database, before anybody saves a record in it. */
const checkWidths = Effect.fnUntraced(function* (definitions: ReadonlyArray<Definition>) {
  const { maxColumns = Infinity } = yield* Database
  for (const { name, fields, table, recoverable } of definitions) {
    const count = Object.keys(fields).length
    const most = maxColumns - (Object.keys(getTableColumns(table)).length - count)
    if (count <= most) continue
    const kind = recoverable ? 'recoverable model' : 'model'
    return yield* Effect.die(
      new TypeError(
        `${name} has ${count} fields, and this database holds at most ${most} in a ${kind}. ` +
          'Move some of them to a model of their own, and link the two.',
      ),
    )
  }
})

/**
 * Runs the given models on the database and access evidence the app provides.
 *
 * @experimental
 */
export const models = (
  name: string,
  list: ReadonlyArray<AnyModel>,
  project?: Projection,
): Layer.Layer<Operations, never, Database | AccessEvidence> => {
  const definitions = definitionsOf(list)
  // Domain lets two models share a command name. One grant would then allow both.
  const seen = new Set<string>()
  for (const operation of definitions.flatMap(({ operations }) => operations)) {
    if (seen.has(operation)) throw new TypeError(`Two operations are named ${operation}. Rename one.`)
    seen.add(operation)
  }
  const logged = new Set<string>()
  for (const event of definitions.flatMap(({ events }) => events)) {
    if (logged.has(event)) throw new TypeError(`Two models log ${event}. Rename one.`)
    logged.add(event)
  }
  for (const { name: from, links } of definitions) {
    for (const { field, target } of links) {
      const listed = definitions.find((definition) => definition.name === target.name)
      if (!listed) {
        throw new TypeError(
          `${from}.${field} points to ${target.name}, which ${name} does not list. Add it to models().`,
        )
      }
      if (listed.recoverable !== target.recoverable) {
        throw new TypeError(
          `${from}.${field} points to ${target.name} as it was before .recoverable(). ` +
            'Pass belongsTo() the same model as models().',
        )
      }
      if (listed.access?.link !== target.access?.link) {
        throw new TypeError(
          `${from}.${field} points to ${target.name} as it was before .access(). ` +
            'Pass belongsTo() the same model as models().',
        )
      }
    }
  }
  const Hosted = Domain.Model(name, {
    aggregates: definitions.map(({ aggregate }) => aggregate),
    queries: definitions.flatMap(({ queries }) => queries),
  } as never) as any
  const Api = Domain.Api(`${name}Api`, { model: Hosted } as never) as any
  const handlers = definitions.flatMap((definition) => definition.handlers) as Array<any>
  const host = databaseHost(new Map(definitions.map((model) => [model.name, model.mapping])), project)
  const live = AccessLive.pipe(
    Layer.provideMerge(Hosted.layer(Layer.mergeAll(...(handlers as [any])))),
    Layer.provide(host),
    Layer.provide(Domain.InMemory),
  ) as unknown as Layer.Layer<never, never, Database | AccessEvidence>

  return Layer.effect(
    Operations,
    Effect.gen(function* () {
      yield* checkWidths(definitions)
      // Only what `live` gives. The context around it can belong to a request, and would then
      // replace the caller of every later one.
      const hosted = yield* Layer.build(live)
      return {
        // A client per call: a Worker may not share one between requests.
        call: (operation, input) =>
          Effect.gen(function* () {
            const headers = yield* RequestHeaders
            const client = yield* Api.clientInProcess as Effect.Effect<any>
            return yield* client[operation](input, { headers }) as Effect.Effect<any, any>
          }).pipe(
            Effect.scoped,
            // Effect would add these to the ones above, and so let a token of the program stand in for a caller.
            Effect.provideService(RpcClient.CurrentHeaders, Headers.empty),
            Effect.provide(hosted),
          ),
      }
    }),
  )
}

const dialect = new SQLiteDialect()

const quoted = (name: string) => `"${name.replaceAll('"', '""')}"`

const createStatements = (table: SQLiteTable): ReadonlyArray<string> => {
  const { name, columns, primaryKeys, foreignKeys, indexes } = getTableConfig(table)
  const list = (columns: ReadonlyArray<{ readonly name: string }>) =>
    columns.map((column) => quoted(column.name)).join(', ')
  const lines = [
    ...columns.map((column) =>
      [
        quoted(column.name),
        column.getSQLType(),
        column.primary ? 'PRIMARY KEY' : '',
        column.notNull ? 'NOT NULL' : '',
      ]
        .filter(Boolean)
        .join(' '),
    ),
    ...primaryKeys.map((key) => `PRIMARY KEY (${list(key.columns)})`),
    ...foreignKeys.map((key) => {
      const { columns, foreignColumns, foreignTable } = key.reference()
      const target = `${quoted(getTableConfig(foreignTable).name)} (${list(foreignColumns)})`
      return `FOREIGN KEY (${list(columns)}) REFERENCES ${target} ON DELETE ${key.onDelete}`
    }),
  ]
  return [
    `CREATE TABLE ${quoted(name)} (${lines.join(', ')})`,
    ...indexes.map(({ config }) => {
      const on = list(config.columns as Array<{ name: string }>)
      const kind = config.unique ? 'UNIQUE INDEX' : 'INDEX'
      const only = config.where ? ` WHERE ${dialect.sqlToQuery(config.where).sql}` : ''
      return `CREATE ${kind} ${quoted(config.name ?? '')} ON ${quoted(name)} (${on})${only}`
    }),
  ]
}

/** Creates every table in an empty database. For tests and local use until migrations exist. */
export const createTables = Effect.fn(function* (list: ReadonlyArray<AnyModel>) {
  const { execute } = yield* Database
  const definitions = definitionsOf(list)
  yield* checkWidths(definitions)
  const tables = [...hostTables, ...definitions.map(({ table }) => table)]
  yield* Effect.forEach(tables.flatMap(createStatements), execute, { discard: true })
})
