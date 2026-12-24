import { type SQL, sql } from 'drizzle-orm'
import type { SQLiteTable } from 'drizzle-orm/sqlite-core'

type Table = SQLiteTable & Record<string, any>
/** A column of the record at one level of a walk. */
export type Level = (column: string) => SQL

const named = (column: { readonly name: string }) => sql.identifier(column.name)

/**
 * The IDs of a record and of every record above it, along the link `field`. `union` drops an ID
 * it already has, so this ends even if the rows form a circle. No model's table can be called `ta_line`, because a
 * model name has no `_`.
 */
export const andAbove = (table: Table, field: string, id: string | SQL): SQL => {
  const [own, link] = [named(table['id']), named(table[field])]
  return sql`(with recursive ta_line(id) as (
    select ${id}
    union
    select level.${link} from ${table} as level join ta_line on level.${own} = ta_line.id
    where level.${link} is not null
  ) select id from ta_line)`
}

/**
 * The IDs of a record and of every record below it. They all share its scope, as links never cross one.
 * With `passes` it goes only through records that meet it, the first one included.
 */
export const andBelow = (table: Table, field: string, id: string, passes?: (level: Level) => SQL): SQL => {
  const [own, link, scope] = [named(table['id']), named(table[field]), named(table['scope'])]
  const met = passes?.((column) => sql`level.${named(table[column])}`)
  return sql`(with recursive ta_line(scope, id) as (
    select level.${scope}, level.${own} from ${table} as level where level.${own} = ${id}${met && sql` and ${met}`}
    union
    select level.${scope}, level.${own} from ${table} as level
    join ta_line on level.${scope} = ta_line.scope and level.${link} = ta_line.id${met && sql` and ${met}`}
  ) select id from ta_line)`
}

/**
 * Selects the `scope` and `id` of the records that `from` names, and of every record below them. `from` is a
 * table with those two columns, and `name` is what the statement calls this selection.
 */
export const belowEach = (table: Table, field: string, name: string, from: string): SQL => {
  const [own, link, scope] = [named(table['id']), named(table[field]), named(table['scope'])]
  const level = sql`select level.${scope} as scope, level.${own} as id`
  // `cross join` makes SQLite start from the few it knows. Without the scope no index finds what is below.
  return sql`${level} from ${sql.identifier(from)} as start
    cross join ${table} as level on level.${scope} = start.scope and level.${own} = start.id
    union
    ${level} from ${sql.identifier(name)} as above
    cross join ${table} as level on level.${scope} = above.scope and level.${link} = above.id`
}
