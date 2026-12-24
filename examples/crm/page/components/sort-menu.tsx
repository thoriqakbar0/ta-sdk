import type { Model } from '@ta-sdk/react'
import { useId } from 'react'
import { goTo } from '../lib/address.ts'
import { canSortBy, type Sort, withSort } from '../lib/list-query.ts'
import { labelOf } from '../lib/words.ts'
import { Button } from './button.tsx'
import { Choice } from './choice.tsx'
import { Icon } from './icon.tsx'
import { Menu } from './menu.tsx'
import type { RecordsProps } from './record-table.tsx'

interface Props extends Pick<RecordsProps, 'place'> {
  model: Model
  sort: Sort
}

/** Puts the list in another order. The columns do the same, where there are columns. */
export function SortMenu({ model, place, sort }: Props) {
  const id = useId()
  const change = (part: Partial<Sort>) =>
    goTo({ page: place.page, query: withSort(place.query, { ...sort, ...part }) })
  return (
    <Menu
      button={(menu) => (
        <Button popoverTarget={menu} aria-label="Sort">
          <Icon name="sort" />
          <span className="tool-name">Sort</span>
        </Button>
      )}
    >
      <div className="field">
        <label htmlFor={id}>Sort by</label>
        <select id={id} value={sort.by} onChange={({ target }) => change({ by: target.value })}>
          <option value="createdAt">When it was added</option>
          {model.fields.filter(canSortBy).map((field) => (
            <option key={field.name} value={field.name}>
              {labelOf(field)}
            </option>
          ))}
        </select>
      </div>
      <div
        onChange={({ target }) => {
          const { value } = target as HTMLInputElement
          change({ direction: value as Sort['direction'] })
        }}
      >
        <Choice
          key={sort.direction}
          name={`${id}-direction`}
          label="Order"
          start={sort.direction}
          options={[
            ['asc', 'Lowest first'],
            ['desc', 'Highest first'],
          ]}
        />
      </div>
    </Menu>
  )
}
