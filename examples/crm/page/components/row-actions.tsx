import type { Model, Saved } from '@ta-sdk/react'
import type { Applies } from '../lib/moves.ts'
import { verbOf } from '../lib/words.ts'
import { ActionButton } from './action-button.tsx'

interface Props {
  model: Model
  record: Saved
  applies?: Applies | undefined
}

/** A button for each one-click action of a record, without those that would change nothing. */
export function RowActions({ model, record, applies = () => true }: Props) {
  return model.actions
    .filter((action) => !action.isDone(record) && applies(action.key, record))
    .map((action) => (
      <ActionButton key={action.key} action={action} record={record}>
        {verbOf(action)}
      </ActionButton>
    ))
}
