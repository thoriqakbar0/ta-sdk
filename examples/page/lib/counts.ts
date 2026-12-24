import type { Field, Model, Operation, Problem } from '@ta-sdk/react'
import { useReading } from './reading.ts'

type Where = Readonly<Record<string, unknown>>
type Count = Operation<{ where: Where }, { count: number }>

const readCounts =
  (count: Count) =>
  ({ wheres }: { wheres: ReadonlyArray<Where> }) =>
    Promise.all(wheres.map(async (where) => (await count({ where })).count))

/** How many records match each filter. The database counts them, so it is right for a million too. */
export const useCounts = ({ count }: Model, wheres: ReadonlyArray<Where>) => {
  // An app that does not offer `count` has pages without numbers.
  const { items, problem } = useReading(count, readCounts, { wheres })
  return { counts: items as ReadonlyArray<number> | undefined, problem }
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
