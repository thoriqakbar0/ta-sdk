import { type ItemOf, useList } from '@ta-sdk/react'
import { useEffect } from 'react'
import { organisation } from './api.ts'
import { type Tree, treeFrom } from './tree.ts'

export type Unit = ItemOf<typeof organisation.ListUnit>
export type Units = Tree<Unit>

/** One tree for each answer, so that every part of the page shares it. */
const trees = new WeakMap<ReadonlyArray<Unit>, Units>()

const treeOf = (units: ReadonlyArray<Unit>) => {
  const known = trees.get(units)
  if (known) return known
  const tree = treeFrom(units)
  trees.set(units, tree)
  return tree
}

/**
 * Every unit of the workspace with its settings. Whoever calls this shares one reading of the list,
 * so the levels above a record take no query of their own. It suits hundreds of units, not millions.
 */
export const useUnits = () => {
  // Written as in LinkSelect, so that a choice of units shares this reading too.
  const { items, problem, hasMore, more } = useList(organisation.ListUnit, {
    limit: 250,
    orderBy: { name: 'asc' },
  })
  useEffect(() => {
    if (hasMore) more()
  }, [items, hasMore, more])
  // Half of the units would show some of them in the wrong place.
  return { units: items && !hasMore ? treeOf(items) : undefined, problem }
}
