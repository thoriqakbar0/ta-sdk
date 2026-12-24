import { type Model, problemFrom } from '@ta-sdk/react'
import { useEffect, useMemo, useState } from 'react'

type Where = Readonly<Record<string, unknown>>

/**
 * How many records there are in all, and in each state. The database counts them, so it is
 * right for a million too. `items` is the list beside it: once that is read again, so is this.
 */
export const useCounts = ({ count, state }: Model, filters: Where, items: unknown) => {
  const [counts, setCounts] = useState<Readonly<Record<string, number>>>()
  const asked = JSON.stringify(filters)
  const choices = useMemo(() => state?.choices ?? [], [state])
  useEffect(() => {
    if (!count || !items) return
    let isLatest = true
    const where: Where = JSON.parse(asked)
    const inState = choices.map((choice) => ({ ...where, [state!.name]: choice }))
    Promise.all([where, ...inState].map((one) => count({ where: one }))).then(
      (found) => {
        if (!isLatest) return
        const names = ['', ...choices]
        setCounts(Object.fromEntries(found.map((one, at) => [names[at]!, one.count])))
      },
      (error: unknown) => {
        // The list itself says what is wrong, and works without its counts.
        problemFrom(error)
        if (isLatest) setCounts(undefined)
      },
    )
    return () => {
      isLatest = false
    }
  }, [count, state, choices, asked, items])
  return { all: counts?.[''], in: (choice: string) => counts?.[choice] }
}
