// Only the SDK's flat, quoted SQLite column declarations are reorderable.
// Leave composite keys, references, predicates and unknown SQL intact.
const field = /"\w+" (text|integer|real|blob)/
const primary = '( PRIMARY KEY)?'
const required = '( NOT NULL)?'
const declaration = field.source + primary + required
const column = new RegExp('(?:[(]|, )(' + declaration + ')(?=, |[)])', 'g')
const objectName = /^CREATE (TABLE|INDEX|UNIQUE INDEX) "([^"]+)"/

function canonical(sql: string) {
  if (!sql.startsWith('CREATE TABLE')) return sql
  const fields = Array.from(sql.matchAll(column), match => match[1]!).sort()
  return sql.replace(column, match => match.slice(0, match.indexOf('"')) + fields.shift())
}

export function sameSchema(left: string[], right: string[]) {
  const sorted = (items: string[]) => JSON.stringify(items.map(canonical).sort())
  return sorted(left) === sorted(right)
}

function objects(schema: string[]) {
  return new Map(schema.map(sql => {
    const name = objectName.exec(sql)?.[2]
    if (!name) throw new Error('Unsupported schema statement: ' + sql)
    return [name, sql]
  }))
}

export function diff(previous: string[], current: string[]) {
  const before = objects(previous)
  const after = objects(current)
  const statements: string[] = []
  const changes: string[] = []
  for (const name of before.keys()) {
    if (!after.has(name)) throw new Error('Removal or rename requires a manual migration: ' + name)
  }

  for (const [name, sql] of after) {
    const old = before.get(name)
    if (!old) {
      const table = /^CREATE UNIQUE INDEX "[^"]+" ON "([^"]+)"/.exec(sql)?.[1]
      if (table && before.has(table)) {
        throw new Error('Check existing rows before adding a uniqueness rule to ' + table + '.')
      }
      statements.push(sql)
      changes.push('+ ' + sql)
      continue
    }
    if (canonical(old) === canonical(sql)) continue
    let stripped = sql
    for (const match of sql.matchAll(column)) {
      const declaration = match[1]!
      const field = declaration.split('"')[1]!
      if (old.includes('"' + field + '" ')) continue
      if (declaration.includes('NOT NULL')) {
        throw new Error(name + '.' + field + ' is required. Backfill existing rows first.')
      }
      stripped = stripped.replace(', ' + declaration, '')
      statements.push('ALTER TABLE "' + name + '" ADD COLUMN ' + declaration)
      changes.push('+ ' + name + '.' + field + ' ' + declaration.split(' ')[1]!.toUpperCase() + ' NULL')
    }
    if (canonical(old) !== canonical(stripped)) {
      throw new Error('Unsafe schema change to ' + name + '. Review a manual migration.\n' + old + '\n' + sql)
    }
  }
  return { statements, changes }
}
