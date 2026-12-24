import { type Change, type Saved, useOperation, useRefresh } from '@ta-sdk/react'
import type { ReactNode } from 'react'
import { Button } from './button.tsx'
import { Refusal } from './refusal.tsx'
import './action-button.css'

interface Props {
  action: Change
  record: Saved
  look?: 'plain' | 'danger'
  onDone?: () => void
  children: ReactNode
}

/** Runs an action on one record with one click. A refusal opens right beside the button. */
export function ActionButton({ action, record, look = 'plain', onDone, children }: Props) {
  const { run, isBusy, problem, clearProblem } = useOperation(action.operation)
  const refresh = useRefresh()
  const start = async () => {
    if (await run(action.inputFrom({}, record))) onDone?.()
  }
  const showLatest = () => {
    clearProblem()
    void refresh()
  }
  return (
    <span className="action">
      <Button look={look} isBusy={isBusy} onClick={start}>
        {children}
      </Button>
      {problem && (
        <Refusal problem={problem} onClose={clearProblem}>
          {problem.code === 'Conflict' && <Button onClick={showLatest}>Show the latest</Button>}
        </Refusal>
      )}
    </span>
  )
}
