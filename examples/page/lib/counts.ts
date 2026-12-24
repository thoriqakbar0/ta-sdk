import type { Field, Model, Problem } from '@ta-sdk/react'
import { useNumbers, type Where } from './numbers.ts'

/** How many records match each filter. The database counts them, so it is right for a million too. */
export const useCounts = (model: Model, wheres: ReadonlyArray<Where>) => {
  const { numbers, problem } = useNumbers(model, wheres.map((where) => [{ kind: 'count', where }]))
  return { counts: numbers?.map(([count = 0]) => count), problem }
}

/** Where a record of this model can stand. `null` is there when it may stand nowhere yet. */
export const statesOf = ({ choices = [], nullable }: Field): ReadonlyArray<string | null> =>
  nullable ? [...choices, null] : choices

/** The states that records matching `filters` can stand in: all of them, or the one it asks for. */
export const statesWithin = (state: Field, filters: Where): ReadonlyArray<string | null> =>
  statesOf(state).filter((value) => !(state.name in filters) || filters[state.name] === value)

export interface StateCounts {
  readonly all: number | undefined
  /** `undefined` too for a state the filters leave out. */
  readonly in: (state: string | null) => number | undefined
  readonly problem: Problem | undefined
}

/** How many records there are in all, and in each state. */
export const useStateCounts = (model: Model, filters: Where = {}): StateCounts => {
  const { state } = model
  const states = state ? statesWithin(state, filters) : []
  const inState = states.map((value) => ({ ...filters, [state!.name]: value }))
  const { counts, problem } = useCounts(model, [filters, ...inState])
  const inOne = (value: string | null) =>
    states.includes(value) ? counts?.[1 + states.indexOf(value)] : undefined
  return { all: counts?.[0], in: inOne, problem }
}
