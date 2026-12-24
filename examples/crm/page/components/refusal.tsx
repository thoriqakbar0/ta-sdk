import { type Problem, useRefresh } from '@ta-sdk/react'
import type { ReactNode } from 'react'
import { Button } from './button.tsx'
import './refusal.css'

interface Props {
  problem: Problem
  onClose?: () => void
  /** Buttons for what a person can do about it. */
  children?: ReactNode
}

/** Says why the app said no, and what to do about it. Put it where the person tried. */
export function Refusal({ problem, onClose, children }: Props) {
  return (
    <div className="refusal" role="alert">
      <strong>{problem.message}</strong>
      {problem.next && <p>{problem.next}</p>}
      {(children || onClose) && (
        <div className="refusal-buttons">
          {children}
          {onClose && (
            <Button look="bare" onClick={onClose}>
              Close
            </Button>
          )}
        </div>
      )}
    </div>
  )
}

/** Reads everything on the screen again, for after a lost connection. */
export function TryAgain() {
  const refresh = useRefresh()
  return <Button onClick={refresh}>Try again</Button>
}
