import * as Domain from '@alchemy.run/domain'
import { type AccessEvidence, AccessLive } from '@ta-sdk/core'
import type { SQLiteTable } from 'drizzle-orm/sqlite-core'
import { getTableConfig } from 'drizzle-orm/sqlite-core'
import * as Context from 'effect/Context'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import { Database } from './database.ts'
import { databaseHost, hostTables } from './host.ts'
import { type AnyModel, Operations } from './model.ts'

/** The headers `AccessEvidence` checks for the current request. Empty means no caller. */
export const RequestHeaders = Context.Reference<Readonly<Record<string, string>>>(
  '@ta-sdk/db/RequestHeaders',
  { defaultValue: () => ({}) },
)

/**
 * Runs the given models on the database and access evidence the app provides.
 *
 * @experimental
 */
export const models = (
  name: string,
  list: ReadonlyArray<AnyModel>,
): Layer.Layer<Operations, never, Database | AccessEvidence> => {
  const definitions = list.map(({ definition }) => definition)
  // Domain lets two models share a command name. One grant would then allow both.
  const seen = new Set<string>()
  for (const operation of definitions.flatMap(({ operations }) => operations)) {
    if (seen.has(operation)) throw new TypeError(`Two operations are named ${operation}. Rename one.`)
    seen.add(operation)
  }
  for (const { name: from, links } of definitions) {
    for (const { field, target } of links) {
      if (definitions.some((definition) => definition.name === target.name)) continue
      throw new TypeError(
        `${from}.${field} points to ${target.name}, which ${name} does not list. Add it to models().`,
      )
    }
  }
  const Hosted = Domain.Model(name, {
    aggregates: definitions.map(({ aggregate }) => aggregate),
    queries: definitions.flatMap(({ queries }) => queries),
  } as never) as any
  const Api = Domain.Api(`${name}Api`, { model: Hosted } as never) as any
  const handlers = definitions.flatMap((definition) => definition.handlers) as Array<any>
  const host = databaseHost(new Map(definitions.map((model) => [model.name, model.mapping])))
  const live = AccessLive.pipe(
    Layer.provideMerge(Hosted.layer(Layer.mergeAll(...(handlers as [any])))),
    Layer.provide(host),
    Layer.provide(Domain.InMemory),
  ) as unknown as Layer.Layer<never, never, Database | AccessEvidence>

  return Layer.effect(
    Operations,
    Effect.gen(function* () {
      const context = yield* Effect.context<never>()
      return {
        // A client per call: a Worker may not share one between requests.
        call: (operation, input) =>
          Effect.gen(function* () {
            const headers = yield* RequestHeaders
            const client = yield* Api.clientInProcess as Effect.Effect<any>
            return yield* client[operation](input, { headers }) as Effect.Effect<any, any>
          }).pipe(Effect.scoped, Effect.provide(context)),
      }
    }),
  ).pipe(Layer.provide(live))
}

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
      return `CREATE ${kind} ${quoted(config.name ?? '')} ON ${quoted(name)} (${on})`
    }),
  ]
}

/** Creates every table in an empty database. For tests and local use until migrations exist. */
export const createTables = Effect.fn(function* (list: ReadonlyArray<AnyModel>) {
  const { execute } = yield* Database
  const tables = [...hostTables, ...list.map(({ definition }) => definition.table)]
  yield* Effect.forEach(tables.flatMap(createStatements), execute, { discard: true })
})
