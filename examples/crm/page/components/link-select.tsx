import { type Field, type Model, type Saved, useList } from '@ta-sdk/react'
import { useState } from 'react'
import { useModel } from '../lib/models.ts'
import { nameOf } from '../lib/values.ts'
import { manyOf } from '../lib/words.ts'
import { Button } from './button.tsx'
import type { InputProps } from './field.tsx'
import { TryAgain } from './refusal.tsx'

interface Props {
  field: Field
  /** What the first option says, such as `Choose` or `Any`. */
  none: string
  input: Pick<InputProps, 'name'> & Partial<InputProps>
  start: string
  onChange?: (id: string) => void
}

/** Chooses the record a link points to, such as the company of a deal. */
export function LinkSelect({ field, ...props }: Props) {
  const model = useModel(field.of)
  // Without the right to see the others there is nothing to choose from.
  if (!model) {
    return (
      <select {...props.input} disabled>
        <option value="">Not visible to you</option>
      </select>
    )
  }
  return <SelectFrom model={model} {...props} />
}

function SelectFrom({ model, none, input, start, onChange }: Omit<Props, 'field'> & { model: Model }) {
  const [chosen, setChosen] = useState(start)
  const { items, problem, hasMore, more } = useList(model.list, {
    limit: 250,
    ...(model.title ? { orderBy: { [model.title.name]: 'asc' } } : {}),
  })
  const records = (items ?? []) as ReadonlyArray<Saved>
  const isListed = records.some(({ id }) => id === chosen)
  const choose = (id: string) => {
    setChosen(id)
    onChange?.(id)
  }
  return (
    <>
      <select {...input} value={chosen} onChange={({ target }) => choose(target.value)}>
        <option value="">{problem ? problem.message : none}</option>
        {chosen && !isListed && <option value={chosen}>{items ? 'The one it has now' : 'Loading'}</option>}
        {records.map((record) => (
          <option key={record.id} value={record.id}>
            {nameOf(model, record)}
          </option>
        ))}
      </select>
      {hasMore && (
        <Button look="bare" onClick={more}>
          Show more {manyOf(model)} to choose from
        </Button>
      )}
      {problem && <TryAgain />}
    </>
  )
}
