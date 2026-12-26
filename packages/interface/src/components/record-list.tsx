import { type Field, type Model, type Saved, useList } from '@ta-sdk/react'
import { type ReactNode, useEffect, useRef } from 'react'
import { useTold } from '../lib/problems.ts'
import { useMedia, useWidth } from '../lib/width.ts'
import { manyOf } from '../lib/words.ts'
import { Button } from './button.tsx'
import { LinkNames } from './link-names.tsx'
import type { ViewProps } from './list-screen.tsx'
import { NoRecords } from './no-records.tsx'
import { RecordCards } from './record-cards.tsx'
import { RecordTable } from './record-table.tsx'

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
export function RecordList(props: ViewProps) {
  const { model, parts, place, opened, query } = props
  const body = useRef<HTMLDivElement>(null)
  const width = useWidth(body)
  const hasPointer = useMedia('(hover: hover)')
  const buttons = hasPointer && !opened ? model.actions.length : 0
  return (
    <div ref={body}>
      <ListResults {...props}>
        {(records) => {
          if (width === 0) return null
          const list = { model, records, parts, place, opened }
          if (width < leastForRows) return <RecordCards {...list} />
          return (
            <RecordTable
              {...list}
              sort={query.sort}
              columns={fittingColumns(model, width, buttons)}
              buttons={buttons}
            />
          )
        }}
      </ListResults>
    </div>
  )
}

interface ResultsProps extends ViewProps {
  children: (records: ReadonlyArray<Saved>) => ReactNode
}

/** Reads the filtered list and its linked names. The layout gets every loaded page together. */
export function ListResults({ model, place, query, onShown, children }: ResultsProps) {
  const { filters, state, sort } = query
  const { items, problem, hasMore, more } = useList(model.list, {
    where: { ...filters, ...state },
    orderBy: { [sort.by]: sort.direction },
  })
  useTold(problem)
  const records = items as ReadonlyArray<Saved> | undefined
  useEffect(() => onShown(records), [onShown, records])
  const isNarrowed = Object.keys({ ...filters, ...state }).length > 0
  if (!records) return problem ? null : <p role="status" className="list-note list-loading">Loading</p>
  if (records.length === 0) return <NoRecords model={model} place={place} isNarrowed={isNarrowed} />
  return (
    <>
      <LinkNames fields={model.columns} records={records}>
        {children(records)}
      </LinkNames>
      {hasMore && (
        <div className="list-more">
          <Button onClick={more}>Show more {manyOf(model)}</Button>
        </div>
      )}
    </>
  )
}
