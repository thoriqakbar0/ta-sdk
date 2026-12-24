import type { Problem } from '@ta-sdk/react'
import { type ReactNode, useCallback, useState } from 'react'
import { TellContext, toSay, useTold } from '../lib/problems.ts'
import { Refusal, TryAgain } from './refusal.tsx'

/**
 * Goes around parts that each read something, such as the charts of a page. When the connection is
 * lost, all of them fail, and one word about it is enough. Each part calls `useTold`, or draws
 * `<Told>` when what it read is needed around `Together` as well.
 */
export function Together({ children }: { children: ReactNode }) {
  const [told, setTold] = useState<Readonly<Record<string, Problem | undefined>>>({})
  const tell = useCallback(
    (part: string, problem: Problem | undefined) => setTold((all) => ({ ...all, [part]: problem })),
    [],
  )
  return (
    <TellContext value={tell}>
      {toSay(Object.values(told)).map((problem) => (
        <Refusal key={`${problem.message} ${problem.next}`} problem={problem}>
          <TryAgain />
        </Refusal>
      ))}
      {children}
    </TellContext>
  )
}

export function Told({ problem }: { problem: Problem | undefined }) {
  useTold(problem)
  return null
}
