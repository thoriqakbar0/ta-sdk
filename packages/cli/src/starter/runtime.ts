import { sameSchema } from '../migrations/diff.ts'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { AccessEvidence } from '@ta-sdk/core'
import { createTables, Database, models } from '@ta-sdk/db'
import { SQLite } from '@ta-sdk/db/sqlite'
import { Effect, Layer, ManagedRuntime } from 'effect'
import { loadModels, type Model } from '../models.ts'

type Policy = { workspace: string; grants: Set<string> }

const checkLocal = (root: string) => {
  const { NODE_ENV = 'development', TA_STAGE, BETTER_AUTH_SECRET } = process.env
  if (NODE_ENV !== 'development' || TA_STAGE !== undefined) {
    throw new Error('The local editor is only available in development.')
  }
  const configured = ['auth.ts', 'ta.config.ts'].some(file => existsSync(join(root, file)))
  if (configured || BETTER_AUTH_SECRET !== undefined) {
    throw new Error('The local editor requires an app without authentication.')
  }
}

// Collect the SDK's DDL so initialization is atomic and reopening never runs CREATE again.
const initialize = Effect.fn(function* (list: Model[]) {
  const db = yield* Database
  const statements: string[] = []
  yield* createTables(list).pipe(Effect.provideService(Database, {
    ...db,
    execute: (sql) => Effect.sync(() => { statements.push(sql) }),
  }))
  const rows = yield* db.read({
    sql: "SELECT sql FROM sqlite_schema WHERE sql IS NOT NULL AND name NOT GLOB 'sqlite_*'",
    params: [],
  })
  if (!rows.length) {
    yield* db.write(statements.map((sql) => ({ sql, params: [] })))
    return
  }
  const schema = rows.map(({ sql }) => String(sql))
  if (!sameSchema(schema, statements)) {
    throw new Error('SQLite schema differs. Back up local.sqlite and run pnpm ta migrate --plan.')
  }
})

export async function openLocal(root: string, policy: Policy) {
  checkLocal(root)
  const registry = await loadModels(root)
  const list = Object.values(registry)
  const filename = join(root, 'local.sqlite')
  const actor = { id: 'local-editor', scope: policy.workspace }
  const evidence = Layer.succeed(AccessEvidence, {
    resolve: () => Effect.sync(() => {
      checkLocal(root)
      return { actor, grants: policy.grants }
    }),
  })
  const layer = models('Local', list).pipe(
    Layer.provide(evidence),
    Layer.provideMerge(SQLite.layer({ filename })),
  )
  const runtime = ManagedRuntime.make(layer)
  try {
    await runtime.runPromise(initialize(list))
    return { registry, filename, workspace: actor.scope, run: runtime.runPromise, close: runtime.dispose }
  } catch (error) {
    await runtime.dispose()
    throw error
  }
}
