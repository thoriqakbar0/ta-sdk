import type { Field } from '@ta-sdk/react'
import { linkTo } from '../lib/address.ts'
import type { StateCounts } from '../lib/counts.ts'
import { withValue } from '../lib/list-query.ts'
import { capital, labelOf } from '../lib/words.ts'
import type { RecordsProps } from './record-table.tsx'
import './state-tabs.css'

interface Props extends Pick<RecordsProps, 'place'> {
  state: Field
  /** Without them the tabs only filter. */
  counts: StateCounts | undefined
}

/** One link for each state, such as Open and Won, with how many there are when `counts` has it. */
export function StateTabs({ state, counts, place }: Props) {
  const now = place.query[state.name]
  const choices = state.choices ?? []
  const isAll = !now || !choices.includes(now)
  const linkFor = (choice?: string) => {
    const query = withValue(place.query, state.name, choice)
    return linkTo({ page: place.page, query })
  }
  return (
    <nav className="tabs" aria-label={labelOf(state)}>
      <a href={linkFor()} aria-current={isAll || undefined}>
        All <small>{counts?.all?.toLocaleString('en-US')}</small>
      </a>
      {choices.map((choice) => (
        <a key={choice} href={linkFor(choice)} aria-current={choice === now || undefined}>
          {capital(choice)} <small>{counts?.in(choice)?.toLocaleString('en-US')}</small>
        </a>
      ))}
    </nav>
  )
}
