import { type Field, type ListOperation, type Model, type Operation, type Problem, useList } from '@ta-sdk/react'

type Where = Readonly<Record<string, unknown>>
type Count = Operation<{ where: Where }, { count: number }>

const nothingToCount: ListOperation = Object.assign(async () => ({ items: [], nextCursor: null }), {
  operation: 'Nothing',
})

/** One for each `count`, so that everything on the screen that asks the same shares the answer. */
const asLists = new WeakMap<Operation, ListOperation>()

/** Several counts as a list of one page. So they are read again after every change, as lists are. */
const asList = (count: Count): ListOperation => {
  const known = asLists.get(count)
  if (known) return known
  const read = async ({ wheres }: { wheres: ReadonlyArray<Where> }) => {
    const found = await Promise.all(wheres.map((where) => count({ where })))
    return { items: found.map((one) => one.count), nextCursor: null }
  }
  const list: ListOperation = Object.assign(read, { operation: count.operation })
  asLists.set(count, list)
  return list
}

/** How many records match each filter. The database counts them, so it is right for a million too. */
export const useCounts = ({ count }: Model, wheres: ReadonlyArray<Where>) => {
  const { items, problem } = useList(count ? asList(count) : nothingToCount, { wheres })
  // An app that does not offer `count` has pages without numbers.
  const counts = count && (items as ReadonlyArray<number> | undefined)
  return { counts, problem }
}

/** Where a record of this model can stand. `null` is there when it may stand nowhere yet. */
export const statesOf = ({ choices = [], nullable }: Field): ReadonlyArray<string | null> =>
  nullable ? [...choices, null] : choices

export interface StateCounts {
  readonly all: number | undefined
  readonly in: (state: string | null) => number | undefined
  readonly problem: Problem | undefined
}

/** How many records there are in all, and in each state. */
export const useStateCounts = (model: Model, filters: Where = {}): StateCounts => {
  const { state } = model
  const states = state ? statesOf(state) : []
  const inState = states.map((value) => ({ ...filters, [state!.name]: value }))
  const { counts, problem } = useCounts(model, [filters, ...inState])
  return { all: counts?.[0], in: (value) => counts?.[1 + states.indexOf(value)], problem }
}
