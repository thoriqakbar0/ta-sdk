import type { Problem } from '@ta-sdk/react'
import { createContext, useContext, useEffect, useId } from 'react'

/** Each problem once, however many parts of the page have the same one. */
export const toSay = (problems: Iterable<Problem | undefined>): ReadonlyArray<Problem> => {
  const byWords = new Map<string, Problem>()
  for (const problem of problems) {
    if (problem) byWords.set(`${problem.message} ${problem.next}`, problem)
  }
  return [...byWords.values()]
}

type Tell = (part: string, problem: Problem | undefined) => void
export const TellContext = createContext<Tell>(() => {})

/** Lets the `Together` around this part say what it could not read. */
export const useTold = (problem: Problem | undefined): void => {
  const part = useId()
  const tell = useContext(TellContext)
  useEffect(() => {
    tell(part, problem)
    return () => tell(part, undefined)
  }, [tell, part, problem])
}
