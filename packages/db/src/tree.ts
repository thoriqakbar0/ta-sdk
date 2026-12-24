import { type SQL, sql } from 'drizzle-orm'
import type { SQLiteTable } from 'drizzle-orm/sqlite-core'

type Table = SQLiteTable & Record<string, any>

const named = (column: { readonly name: string }) => sql.identifier(column.name)

/**
 * The IDs of a record and of every record above it, along the link `field`. `union` drops an ID
 * it already has, so this ends even if the rows form a circle. No model's table can be called `ta_line`, because a
 * model name has no `_`.
 */
export const andAbove = (table: Table, field: string, id: string): SQL => {
  const [own, link] = [named(table['id']), named(table[field])]
  return sql`(with recursive ta_line(id) as (
    select ${id}
    union
    select level.${link} from ${table} as level join ta_line on level.${own} = ta_line.id
    where level.${link} is not null
  ) select id from ta_line)`
}

/** The IDs of a record and of every record below it. They all share its scope, as links never cross one. */
export const andBelow = (table: Table, field: string, id: string): SQL => {
  const [own, link, scope] = [named(table['id']), named(table[field]), named(table['scope'])]
  return sql`(with recursive ta_line(scope, id) as (
    select level.${scope}, level.${own} from ${table} as level where level.${own} = ${id}
    union
    select level.${scope}, level.${own} from ${table} as level
    join ta_line on level.${scope} = ta_line.scope and level.${link} = ta_line.id
  ) select id from ta_line)`
}
