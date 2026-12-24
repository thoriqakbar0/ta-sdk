import { addDays, afterMonday, today } from './days.ts'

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
