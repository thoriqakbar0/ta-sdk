import type { Model } from '@ta-sdk/react'
import { linkTo } from '../lib/address.ts'
import { manyOf } from '../lib/words.ts'
import type { ListPlace } from './list-screen.tsx'

interface Props {
  model: Model
  place: ListPlace
  /** Whether filters may be what hides them. */
  isNarrowed: boolean
}

/** Takes the place of the records when there are none, and says what to do about it. */
export function NoRecords({ model, place, isNarrowed }: Props) {
  const many = manyOf(model)
  const { view } = place.query
  const all = linkTo({ page: place.page, query: view ? { view } : {} })
  return (
    <div className="list-empty">
      <h2>{isNarrowed ? `No ${many} match` : `No ${many} yet`}</h2>
      {isNarrowed && <a href={all}>Show all {many}</a>}
      {!isNarrowed && model.create && <p>Add your first one, and it shows up here.</p>}
    </div>
  )
}
