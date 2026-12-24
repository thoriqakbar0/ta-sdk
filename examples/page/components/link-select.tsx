import { type Change, type Field, type Model, type Saved, useList, useOffered } from '@ta-sdk/react'
import { type ReactNode, useState } from 'react'
import { notVisible } from '../lib/link-names.ts'
import { useSeesAll } from '../lib/me.ts'
import { useModel, useMyModels } from '../lib/models.ts'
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
  /** What it is filled in for. Then it leaves out the places where this person may not do that. */
  change?: Change | undefined
  onChange?: (id: string) => void
}

/** Chooses the record a link points to, such as the company of a deal. */
export function LinkSelect({ field, change, ...props }: Props) {
  const model = useModel(field.of)
  const changed = useMyModels().find((one) => changeIn(one, change))
  const places = change && changed?.within?.link === field.name ? { model: changed, change } : undefined
  // Without the right to see the others there is nothing to choose from.
  if (!model) {
    return (
      <select {...props.input} disabled>
        <option value="">{notVisible}</option>
      </select>
    )
  }
  return <SelectFrom model={model} places={places} {...props} />
}

/** The same change on another reading of its model. */
const changeIn = ({ create, forms }: Model, change: Change | undefined) =>
  [create, ...forms].find((one) => one && one.operation === change?.operation)

/** What decides whether a record may go to a place: the model of that record, and what is done to it. */
interface Places {
  model: Model
  change: Change
}

interface SelectFromProps extends Omit<Props, 'field' | 'change'> {
  model: Model
  places: Places | undefined
}

function SelectFrom({ model, places, none, input, start, onChange }: SelectFromProps) {
  const elsewhere = useSeesAll(model) ? 'The one it has now' : notVisible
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
        {chosen && !isListed && <option value={chosen}>{items ? elsewhere : 'Loading'}</option>}
        {records.map((record) => {
          const option = (
            <option key={record.id} value={record.id}>
              {nameOf(model, record)}
            </option>
          )
          // What is chosen stays, or the browser would show another one.
          if (!places || record.id === chosen) return option
          return (
            <Place key={record.id} id={record.id} {...places}>
              {option}
            </Place>
          )
        })}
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

/** One choice, unless the app would refuse to put a record there. */
function Place({ id, model, change, children }: Places & { id: string; children: ReactNode }) {
  const there = useOffered(model, { [model.within!.link]: id })
  return changeIn(there, change) && children
}
