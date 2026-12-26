import { DatabaseSync } from 'node:sqlite'
import { existsSync } from 'node:fs'
import { snapshot } from '../cloudflare/source.ts'
import { application } from '../cloudflare/worker.ts'
import { sameSchema } from './diff.ts'
import { history, save } from './history.ts'
import { schema, schemaOf } from './schema.ts'

export async function migrate(args: string[]) {
  if (args.length > 1 || (args.length && args[0] !== '--plan')) {
    throw new Error('Use ta migrate [--plan].')
  }
  const preview = args.length > 0
  const { registry } = await snapshot(process.cwd())
  const list = Object.values(registry)
  const current = await schemaOf(list, application('Local', list).roles)
  const { files, next } = history(current)
  const all = next ? [...files, next] : files
  const path = 'local.sqlite'
  const db = new DatabaseSync(preview && !existsSync(path) ? ':memory:' : path, { readOnly: preview })
  try {
    if (!preview) db.exec('BEGIN IMMEDIATE')
    const inspect = () => db.prepare(schema).all().map(row => String(row.sql))
    const actual = inspect()
    const index = all.findIndex(file => sameSchema(file.snapshot.models, actual))
    if (actual.length && index === -1) {
      throw new Error('Unknown SQLite schema. Restore its migration history.')
    }
    const pending = all.slice(index + 1)
    if (next) console.log('New migration:', next.name)
    for (const file of pending) {
      console.log('SQLite:', file.name)
      for (const change of file.changes) console.log('  ' + change)
    }
    if (preview) return 'No changes applied.'
    for (const file of pending) for (const statement of file.statements) db.exec(statement)
    if (!sameSchema(inspect(), current.models)) throw new Error('SQLite schema differs after migration.')
    if (next) save(next)
    db.exec('COMMIT')
    return 'SQLite is up to date.'
  } finally {
    db.close()
  }
}
