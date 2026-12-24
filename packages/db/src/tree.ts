import { type SQL, sql } from 'drizzle-orm'
import type { SQLiteTable } from 'drizzle-orm/sqlite-core'

type Table = SQLiteTable & Record<string, any>

const named = (column: { readonly name: string }) => sql.identifier(column.name)

/**
 * The IDs of a record and of every record above it, along the link `field`. `union` drops an ID
 * it already has, so this ends even if the rows form a circle.
 */
export const andAbove = (table: Table, field: string, id: string): SQL => {
  const [own, link] = [named(table['id']), named(table[field])]
  return sql`(with recursive line(id) as (
    select ${id}
    union
    select level.${link} from ${table} as level join line on level.${own} = line.id
    where level.${link} is not null
  ) select id from line)`
}

/** The IDs of a record and of every record below it. They all share its scope, as links never cross one. */
export const andBelow = (table: Table, field: string, id: string): SQL => {
  const [own, link, scope] = [named(table['id']), named(table[field]), named(table['scope'])]
  return sql`(with recursive line(scope, id) as (
    select level.${scope}, level.${own} from ${table} as level where level.${own} = ${id}
    union
    select level.${scope}, level.${own} from ${table} as level
    join line on level.${scope} = line.scope and level.${link} = line.id
  ) select id from line)`
}
