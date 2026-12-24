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

/**
 * Selects the records that `firsts` names and every record below them, for a selection that the statement calls `name`.
 * `firsts` selects `start`, `scope`, `first` and `id`: what its rows carry along, their scope, the ID to begin at, and
 * `null`. Skip those rows, which have no `id`. With `passes` it goes only through records that meet it, the first ones
 * included.
 *
 * Each table named here counts, every time a statement uses `name`, towards a limit of SQLite on nested selections.
 * So the first record and those below it are found in one place, and not in one each.
 */
export const belowEach = (
  table: Table,
  field: string,
  name: string,
  firsts: SQL,
  passes?: (level: Level) => SQL,
): SQL => {
  const [own, link, scope] = [named(table['id']), named(table[field]), named(table['scope'])]
  const met = passes?.((column) => sql`level.${named(table[column])}`)
  // `cross join` makes SQLite start from the few it knows. The `+` keeps it from reading the whole scope for `first`.
  return sql`${firsts}
    union
    select above.start, level.${scope}, null, level.${own} from ${sql.identifier(name)} as above
    cross join ${table} as level
      on +level.${scope} = above.scope and (
        level.${own} = above.first or (level.${scope} = above.scope and level.${link} = above.id)
      )${met && sql` where ${met}`}`
}
