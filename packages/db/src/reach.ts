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

// No model's table can have these names, because a model name has no `_`.
const given = 'ta_given'
const starts = 'ta_starts'
const branchesOf = ({ table }: Tree) => `ta_mine_${getTableName(table)}`
const walksOf = ({ table, field }: Tree) => `ta_below_${getTableName(table)}_${field}`

/** The branch a record is in and every one above that, by ID. A record of the tree itself comes first. */
const wayUp = (table: Target['table'], { column, tree }: BranchRule) =>
  andAbove(tree.table, tree.field, sql`${table[column]}`)
export type Line = ReadonlyArray<string>

/** One `within` in a filter: the record it names, in its tree. */
export interface Walk {
  readonly tree: Tree & { readonly access: Rule }
  readonly id: string
}

/**
 * What one caller may see and change. Nothing else knows the scope or the branch, so every read takes
 * its first condition from here, and starts with `from`. Every command asks `reaches` before it answers.
 */
export const sightOf = (caller: Caller) => {
  const scope = scopeOf(caller)
  const { within } = caller
  const inScope = (table: Target['table']) => eq(table['scope'], scope)
  /** Whether an ID is one of the caller's branches or below it, in a statement that starts with `from`. */
  const inBranch = (id: SQL, { tree }: BranchRule) =>
    sql`${id} in (select id from ${sql.identifier(branchesOf(tree))} where id is not null)`
  /** The same as `rows`, for one record that is already chosen. Up from it is a shorter way than down to it. */
  const one = (table: Target['table'], rule: Rule): SQL | undefined => {
    if (!within) return inScope(table)
    if (!rule) return none
    const branches = sql`(select value from json_each(${JSON.stringify(within)}))`
    return and(inScope(table), sql`exists (select 1 from ${wayUp(table, rule)} where id in ${branches})`)
  }

  return {
    /** Where this caller's records are, and what a cursor of theirs belongs to. */
    scope,
    within,
    /** The records of a table they see. Those of a model without a rule are closed to a branch. */
    rows: (table: Target['table'], rule: Rule): SQL | undefined => {
      if (!within) return inScope(table)
      return rule ? and(inScope(table), inBranch(sql`${table[rule.column]}`, rule)) : none
    },
    one,
    /** Those of them they may also move or remove, as `holdsPlace` says. It goes up from the link instead of the record. */
    placed: (table: Target['table'], rule: Rule): SQL | undefined =>
      one(table, rule && { ...rule, column: rule.link }),
    /** The records a link may lead to. A model without a rule belongs to everybody in the scope. */
    linkable: ({ table, access }: Target): SQL | undefined => (access ? one(table, access) : inScope(table)),
    /** Selects the way up from a record as a JSON array, for `reaches` and `holdsPlace`. Only a role in a branch needs it. */
    line: (table: Target['table'], rule: Rule): SQL | undefined =>
      within && rule && sql`(select json_group_array(id) from ${wayUp(table, rule)})`,
    /** Whether they may work on a stored record, given its scope and the way up from it. */
    reaches: (its: string, line: Line = []): boolean =>
      its === scope && (!within || within.some((branch) => line.includes(branch))),
    /** Whether they may move or remove it as well. The place of a branch belongs to whoever has the record above it. */
    holdsPlace: (id: string, line: Line = []): boolean =>
      !within || within.some((branch) => branch !== id && line.includes(branch)),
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
