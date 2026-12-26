import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { diff, sameSchema } from './diff.ts'
import { schema, type schemaOf } from './schema.ts'

type Snapshot = Awaited<ReturnType<typeof schemaOf>>
export type Migration = ReturnType<typeof migration>
const folder = 'migrations'

function migration(index: number, previous: Snapshot | undefined, snapshot: Snapshot) {
  if (previous && !sameSchema(previous.auth, snapshot.auth)) {
    throw new Error('Authentication schema changed. Review a manual migration.')
  }
  const { statements, changes } = diff(previous?.models ?? [], snapshot.models)
  const sql = [...(previous ? [] : snapshot.auth), ...statements].map(s => s + ';\n').join('')
  const name = String(index).padStart(4, '0') + '_models.sql'
  const hash = createHash('sha256').update(sql).digest('hex')
  return { name, hash, sql, snapshot, statements, changes }
}

export function history(current: Snapshot) {
  const entries = new Set(existsSync(folder) ? readdirSync(folder) : [])
  const files: Migration[] = []
  while (entries.size) {
    const index = files.length + 1
    const name = String(index).padStart(4, '0') + '_models.sql'
    if (!entries.delete(name) || !entries.delete(name + '.json')) {
      throw new Error('Unexpected migration or missing snapshot. Expected ' + name + ' and its .json file.')
    }
    const snapshot = JSON.parse(readFileSync(join(folder, name + '.json'), 'utf8'))
    const file = migration(index, files.at(-1)?.snapshot, snapshot)
    if (!file.sql || file.sql !== readFileSync(join(folder, name), 'utf8')) {
      throw new Error('Migration differs from its snapshot: ' + name)
    }
    files.push(file)
  }
  const pending = migration(files.length + 1, files.at(-1)?.snapshot, current)
  const next = pending.sql ? pending : undefined
  const db = new DatabaseSync(':memory:')
  try {
    for (const file of next ? [...files, next] : files) {
      db.exec(file.sql)
      const actual = db.prepare(schema).all().map(row => String(row.sql))
      if (!sameSchema(actual, [...file.snapshot.auth, ...file.snapshot.models])) {
        throw new Error('Schema replay failed at ' + file.name)
      }
    }
  } finally {
    db.close()
  }
  return { files, next }
}

export function save(file: Migration) {
  mkdirSync(folder, { recursive: true })
  const path = join(folder, file.name)
  writeFileSync(path, file.sql, { flag: 'wx' })
  writeFileSync(path + '.json', JSON.stringify(file.snapshot, null, 2) + '\n', { flag: 'wx' })
}
