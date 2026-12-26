import { auth } from '@ta-sdk/auth'
import { createTables, Database } from '@ta-sdk/db'
import { SQLite } from '@ta-sdk/db/sqlite'
import { Effect } from 'effect'
import { randomUUID } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import type { Model } from '../models.ts'
import type { application } from '../cloudflare/worker.ts'

// Derive the baseline from two empty databases. Never open the developer's file.
export async function schemaOf(list: Model[], roles: ReturnType<typeof application>['roles']) {
  const db = new DatabaseSync(':memory:')
  try {
    const app = auth({ database: db, roles, address: 'https://schema.example', secret: randomUUID() })
    await app.createTables()
    const tables = await Effect.runPromise(Effect.gen(function* () {
      yield* createTables(list)
      return yield* (yield* Database).read({ sql: schema, params: [] })
    }).pipe(Effect.provide(SQLite.layer({ filename: ':memory:' }))))
    const authSql = db.prepare(schema).all().map(row => String(row.sql))
    for (const row of tables) db.exec(String(row.sql))
    return { auth: authSql, models: tables.map(row => String(row.sql)) }
  } finally {
    db.close()
  }
}

export const schema = `SELECT sql FROM sqlite_schema
  WHERE sql IS NOT NULL AND name NOT GLOB 'sqlite_*' ORDER BY rowid`
