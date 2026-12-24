import type { CurrentActor } from '@ta-sdk/core'
import { and, eq, getTableName, type SQL, sql, WithSubquery } from 'drizzle-orm'
import type { Database } from './database.ts'
import type { BranchRule, Target, Tree } from './fields.ts'
import { andAbove, andBelow, belowEach, type Level } from './tree.ts'

type Caller = typeof CurrentActor.Service
type Drizzle = Database['Service']['drizzle']
type Rule = BranchRule | undefined

/** Matches nothing. */
const none = sql`0`

/** A workspace and a personal owner never share a scope, even with equal IDs. */
const scopeOf = ({ scope, id }: Caller) => (scope === undefined ? `owner:${id}` : `workspace:${scope}`)

/**
 * The scope a command writes in. No command keeps to a branch yet, so `Access` refuses them all to a
 * caller who has only that. One that still gets here is stopped too.
 */
export const writeScopeOf = (caller: Caller): string => {
  if (caller.within) throw new Error('A command cannot keep to a branch yet, so it does not run for a role in one.')
  return scopeOf(caller)
}

// No model's table can have these names, because a model name has no `_`.
const given = 'ta_given'
const starts = 'ta_starts'
const branchesOf = ({ table }: Tree) => `ta_mine_${getTableName(table)}`
const walksOf = ({ table, field }: Tree) => `ta_below_${getTableName(table)}_${field}`

/** One `within` in a filter: the record it names, in its tree. */
export interface Walk {
  readonly tree: Tree & { readonly access: Rule }
  readonly id: string
}

/**
 * What one caller may see, for one statement. Nothing else knows the scope or the branch, so every
 * read takes its first condition from here, and starts with `from`.
 */
export const sightOf = (caller: Caller) => {
  const scope = scopeOf(caller)
  const { within } = caller
  const inScope = (table: Target['table']) => eq(table['scope'], scope)
  /** Whether an ID is one of the caller's branches or below it, in a statement that starts with `from`. */
  const inBranch = (id: SQL, { tree }: BranchRule) =>
    sql`${id} in (select id from ${sql.identifier(branchesOf(tree))} where id is not null)`

  return {
    /** What a cursor of this caller belongs to. */
    scope,
    within,
    /** The records of a table they see. Those of a model without a rule are closed to a branch. */
    rows: (table: Target['table'], rule: Rule): SQL | undefined => {
      if (!within) return inScope(table)
      return rule ? and(inScope(table), inBranch(sql`${table[rule.column]}`, rule)) : none
    },
    /** The same as `rows`, for one record that is already chosen. Up from it is a shorter way than down to it. */
    one: (table: Target['table'], rule: Rule): SQL | undefined => {
      if (!within) return inScope(table)
      if (!rule) return none
      const line = andAbove(rule.tree.table, rule.tree.field, sql`${table[rule.column]}`)
      return and(inScope(table), sql`exists (select 1 from json_each(${JSON.stringify(within)}) where value in ${line})`)
    },
    /** The IDs of a record and of all below it, reached only through records they see, so that it tells nothing of others. */
    below: ({ tree, id }: Walk): SQL => {
      if (!within) return andBelow(tree.table, tree.field, id)
      return sql`(select id from ${sql.identifier(walksOf(tree))} where start = ${id} and id is not null)`
    },
    /**
     * Starts a statement that uses `rows` with these rules and `below` with these walks. It walks each branch once, and
     * each tree once for all its walks. SQLite limits how often a statement can use those, so a test holds the largest one.
     */
    from: (drizzle: Drizzle, rules: ReadonlyArray<Rule>, walks: ReadonlyArray<Walk>): Pick<Drizzle, 'select'> => {
      if (!within) return drizzle
      const trees = new Map(rules.flatMap((rule) => (rule ? [[branchesOf(rule.tree), rule.tree] as const] : [])))
      const walked = new Map(walks.map(({ tree }) => [walksOf(tree), tree] as const))
      const asked = JSON.stringify(walks.map(({ tree, id }) => [walksOf(tree), id]))
      const named = (name: string, selected: SQL) => new WithSubquery(selected, {}, name, true)
      const mine = sql`select null as start, scope, id as first, null as id from ${sql.identifier(given)}`
      return drizzle.with(
        // Each as one bound value, because D1 takes few.
        named(given, sql`select ${scope} as scope, value as id from json_each(${JSON.stringify(within)})`),
        ...Array.from(trees, ([name, { table, field }]) => named(name, belowEach(table, field, name, mine))),
        named(starts, sql`select ${scope} as scope, value ->> 0 as tree, value ->> 1 as id from json_each(${asked})`),
        ...Array.from(walked, ([name, { table, field, access: rule }]) => {
          const firsts = sql`select id as start, scope, id as first, null as id from ${sql.identifier(starts)} where tree = ${sql.raw(`'${name}'`)}`
          const passes = (level: Level) => (rule ? inBranch(level(rule.column), rule) : none)
          return named(name, belowEach(table, field, name, firsts, passes))
        }),
      )
    },
  }
}
export type Sight = ReturnType<typeof sightOf>
