import { type Change, type Model, type Saved, useOffered } from '@ta-sdk/react'
import type { Applies } from '../lib/moves.ts'
import { verbOf } from '../lib/words.ts'
import { ActionButton } from './action-button.tsx'

interface Props {
  model: Model
  record: Saved
  applies?: Applies | undefined
  onDone?: (action: Change) => void
}

/** A button for each one-click action this person may run on a record, without those that would change nothing. */
export function RowActions({ model, record, applies = () => true, onDone }: Props) {
  return useOffered(model, record).actions
    .filter((action) => !action.isDone(record) && applies(action.key, record))
    .map((action) => (
      <ActionButton key={action.key} action={action} record={record} onDone={() => onDone?.(action)}>
        {verbOf(action)}
      </ActionButton>
    ))
}
