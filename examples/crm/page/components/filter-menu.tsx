import type { Field, Model } from '@ta-sdk/react'
import { useId } from 'react'
import { goTo } from '../lib/address.ts'
import { filtersOf, withValue } from '../lib/list-query.ts'
import { capital, labelOf } from '../lib/words.ts'
import { Button } from './button.tsx'
import { Icon } from './icon.tsx'
import { LinkSelect } from './link-select.tsx'
import { Menu } from './menu.tsx'
import type { RecordsProps } from './record-table.tsx'

interface Props extends Pick<RecordsProps, 'place'> {
  model: Model
  /** How many filters are on. */
  count: number
}

/** Narrows the list by a choice, a yes or no, or the record it belongs to. */
export function FilterMenu({ model, place, count }: Props) {
  const fields = filtersOf(model)
  if (fields.length === 0) return null
  const choose = (field: Field) => (value: string) =>
    goTo({ page: place.page, query: withValue(place.query, field.name, value) })
  return (
    <Menu
      button={(menu) => (
        <Button popoverTarget={menu} aria-label={count > 0 ? `Filter, ${count} on` : 'Filter'}>
          <Icon name="filter" />
          <span className="tool-name">Filter</span>
          {count > 0 && <b className="tool-count">{count}</b>}
        </Button>
      )}
    >
      {fields.map((field) => {
        const value = place.query[field.name] ?? ''
        // A new key when the address changes, such as after `Show all`.
        const key = `${field.name} ${value}`
        return <FilterBy key={key} field={field} value={value} onChange={choose(field)} />
      })}
    </Menu>
  )
}

interface FilterByProps {
  field: Field
  value: string
  onChange: (value: string) => void
}

function FilterBy({ field, value, onChange }: FilterByProps) {
  const id = useId()
  const { name, type, choices = [] } = field
  const options =
    type === 'boolean'
      ? [['true', 'Yes'], ['false', 'No']]
      : choices.map((choice) => [choice, capital(choice)])
  return (
    <div className="field">
      <label htmlFor={id}>{labelOf(field)}</label>
      {type === 'id' ? (
        <LinkSelect field={field} none="Any" input={{ id, name }} start={value} onChange={onChange} />
      ) : (
        <select id={id} name={name} value={value} onChange={({ target }) => onChange(target.value)}>
          <option value="">Any</option>
          {options.map(([option, label]) => (
            <option key={option} value={option}>
              {label}
            </option>
          ))}
        </select>
      )}
    </div>
  )
}
