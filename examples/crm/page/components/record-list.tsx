import { type Field, type Model, type Saved, useList } from '@ta-sdk/react'
import { useEffect, useRef } from 'react'
import { useMedia, useWidth } from '../lib/width.ts'
import { manyOf } from '../lib/words.ts'
import { Button } from './button.tsx'
import { LinkNames } from './link-names.tsx'
import type { ViewProps } from './list-screen.tsx'
import { NoRecords } from './no-records.tsx'
import { RecordCards } from './record-cards.tsx'
import { RecordTable } from './record-table.tsx'
import { Refusal, TryAgain } from './refusal.tsx'

/** How much room a row needs, in pixels. With less, each record is a small card. */
const leastForRows = 620
const titleWidth = 230
const columnWidth = 125
const buttonWidth = 80

/** The columns that fit beside the title. Where a record stands always does. */
const fittingColumns = ({ columns, state }: Model, width: number, buttons: number) => {
  const room = Math.max(1, Math.floor((width - titleWidth - buttons * buttonWidth) / columnWidth))
  if (columns.length <= room) return columns
  const others = columns.filter((field) => field !== state).slice(0, state ? room - 1 : room)
  return columns.filter((field) => field === state || others.includes(field))
}

/** The records in rows, or as cards where rows do not fit. */
export function RecordList({ model, parts, place, opened, query, onShown }: ViewProps) {
  const { filters, state, sort } = query
  const { items, problem, hasMore, more } = useList(model.list, {
    where: { ...filters, ...state },
    orderBy: { [sort.by]: sort.direction },
  })
  const records = items as ReadonlyArray<Saved> | undefined
  const body = useRef<HTMLDivElement>(null)
  const width = useWidth(body)
  const hasPointer = useMedia('(hover: hover)')
  useEffect(() => onShown(records), [onShown, records])

  // A finger opens the record for them, and beside an open record there is less room.
  const rowButtons = hasPointer && !opened ? model.actions.length : 0
  const isNarrowed = Object.keys({ ...filters, ...state }).length > 0
  const list = { model, records: records ?? [], parts, place, opened }
  return (
    <div ref={body}>
      {problem && (
        <Refusal problem={problem}>
          <TryAgain />
        </Refusal>
      )}
      {!records && !problem && <p className="list-note list-loading">Loading</p>}
      {records?.length === 0 && <NoRecords model={model} place={place} isNarrowed={isNarrowed} />}
      {width > 0 && list.records.length > 0 && (
        <LinkNames fields={model.columns} records={list.records}>
          {width < leastForRows ? (
            <RecordCards {...list} />
          ) : (
            <RecordTable
              {...list}
              sort={sort}
              columns={fittingColumns(model, width, rowButtons)}
              buttons={rowButtons}
            />
          )}
        </LinkNames>
      )}
      {hasMore && (
        <div className="list-more">
          <Button onClick={more}>Show more {manyOf(model)}</Button>
        </div>
      )}
    </div>
  )
}
