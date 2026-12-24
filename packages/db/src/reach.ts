import type { CurrentActor } from '@ta-sdk/core'
import { and, eq, getTableName, type SQL, sql, WithSubquery } from 'drizzle-orm'
import type { Database } from './database.ts'
import type { BranchRule, Target, Tree } from './fields.ts'
import { andAbove, belowEach, type Level } from './tree.ts'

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
const branchesOf = ({ table }: Tree) => `ta_mine_${getTableName(table)}`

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
    sql`${id} in (select id from ${sql.identifier(branchesOf(tree))})`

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
    /** What a walk down a tree must meet at each level, so that it tells nothing about hidden ones. */
    passes: (rule: Rule): ((level: Level) => SQL) | undefined => {
      if (!within) return undefined
      return (level) => (rule ? inBranch(level(rule.column), rule) : none)
    },
    /** Starts a statement that uses `rows` or `passes` with these rules. It walks each branch once. */
    from: (drizzle: Drizzle, rules: ReadonlyArray<Rule>): Pick<Drizzle, 'select'> => {
      if (!within) return drizzle
      const trees = new Map(rules.flatMap((rule) => (rule ? [[branchesOf(rule.tree), rule.tree] as const] : [])))
      const named = (name: string, selected: SQL) => new WithSubquery(selected, {}, name, true)
      return drizzle.with(
        named(given, sql`select ${scope} as scope, value as id from json_each(${JSON.stringify(within)})`),
        ...Array.from(trees, ([name, { table, field }]) => named(name, belowEach(table, field, name, given))),
      )
    },
  }
}
export type Sight = ReturnType<typeof sightOf>
