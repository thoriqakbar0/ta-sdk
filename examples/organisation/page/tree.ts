interface Node {
  readonly id: string
  readonly parentId: string | null
}

export interface Tree<Unit> {
  readonly get: (id: string | undefined) => Unit | undefined
  /** Units with nothing above them. */
  readonly tops: ReadonlyArray<Unit>
  readonly childrenOf: (id: string) => ReadonlyArray<Unit>
  /** The unit itself, then its parent, and so on up to the top. */
  readonly lineOf: (id: string) => ReadonlyArray<Unit>
  /** Everything below a unit, without the unit. */
  readonly below: (id: string) => ReadonlyArray<Unit>
}

/** Makes the tree from a flat list, and keeps the order of the list on every level. */
export const treeFrom = <Unit extends Node>(units: ReadonlyArray<Unit>): Tree<Unit> => {
  const byId = new Map<string, Unit>(units.map((unit) => [unit.id, unit]))
  const parentOf = ({ parentId }: Unit) => (parentId === null ? undefined : byId.get(parentId))
  const children = Map.groupBy(units, (unit) => parentOf(unit)?.id)
  const childrenOf = (id: string) => children.get(id) ?? []

  // The database keeps circles out. But a list is read in pages, and a move between two of them can
  // make it look like one, so both walks pass a unit only once.
  const lineOf = (id: string) => {
    const line = new Set<Unit>()
    for (let unit = byId.get(id); unit && !line.has(unit); unit = parentOf(unit)) line.add(unit)
    return [...line]
  }
  const below = (id: string) => {
    const found = new Set(childrenOf(id))
    for (const unit of found) for (const child of childrenOf(unit.id)) found.add(child)
    return [...found].filter((unit) => unit.id !== id)
  }
  return { get: (id = '') => byId.get(id), tops: children.get(undefined) ?? [], childrenOf, lineOf, below }
}

/**
 * The unit an address opens: the one it names, or else the only one at the top. With several there,
 * none of them comes before the others.
 */
export const unitToOpen = <Unit>(tree: Tree<Unit>, id: string | undefined): Unit | undefined => {
  if (id) return tree.get(id)
  const [first, ...others] = tree.tops
  return others.length === 0 ? first : undefined
}
