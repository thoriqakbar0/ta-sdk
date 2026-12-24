import type { Field, Model } from '@ta-sdk/react'
import { linkTo } from './address.ts'
import { statesOf } from './counts.ts'
import { addDays, afterMonday, today } from './days.ts'
import { pageOf } from './pages.ts'
import { capital, labelOf } from './words.ts'

export interface Bar {
  readonly name: string
  readonly value: number
  /** Where the records behind it are, if a list can show just those. */
  readonly link?: string | undefined
}

/** A bar for each state that has a value. No list can show only the records without a state, so that bar has no link. */
export const stateBars = (
  model: Model,
  state: Field,
  valueIn: (value: string | null) => number | undefined,
  hasPage: boolean,
  /** What else narrows the records, as in the address. */
  query: Readonly<Record<string, string>> = {},
): ReadonlyArray<Bar> =>
  statesOf(state).flatMap((one) => {
    const value = valueIn(one)
    if (value === undefined) return []
    const name = one === null ? `No ${labelOf(state).toLowerCase()}` : capital(one)
    const isListed = one !== null && hasPage
    const itsQuery = { ...query, [state.name]: one ?? '' }
    return [{ name, value, link: isListed ? linkTo({ page: pageOf(model), query: itsQuery }) : undefined }]
  })

const steps = [1, 2, 5]

/** Round numbers from 0 up to at least the highest value, for the lines behind a chart. */
export const ticksFor = (highest: number, most = 4): ReadonlyArray<number> => {
  let step = 1
  for (let size = 1; highest / step > most; size *= 10) {
    step = steps.map((one) => one * size).find((one) => highest / one <= most) ?? step
  }
  const count = Math.max(1, Math.ceil(highest / step))
  return Array.from({ length: count + 1 }, (_, at) => at * step)
}

export interface Week {
  readonly first: string
  readonly last: string
}

/** The weeks around this one, from Monday to Sunday. */
export const weeksAround = (before: number, after: number, day = today()): ReadonlyArray<Week> => {
  const monday = addDays(day, -afterMonday(day))
  return Array.from({ length: before + 1 + after }, (_, at) => {
    const first = addDays(monday, 7 * (at - before))
    return { first, last: addDays(first, 6) }
  })
}
