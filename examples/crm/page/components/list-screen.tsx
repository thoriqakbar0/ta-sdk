import { type Field, type ItemOf, type ListOperation, type Model, type Saved, useList } from '@ta-sdk/react'
import { type ComponentType, type ReactNode, useRef } from 'react'
import { goInstead, goTo, linkTo, useAddress } from '../lib/address.ts'
import { useCounts } from '../lib/counts.ts'
import { readQuery } from '../lib/list-query.ts'
import { useModelOf } from '../lib/models.ts'
import { pageName, pageOf } from '../lib/pages.ts'
import { useMedia, useWidth } from '../lib/width.ts'
import { manyOf, oneOf } from '../lib/words.ts'
import { Button } from './button.tsx'
import { Dialog } from './dialog.tsx'
import { FilterMenu } from './filter-menu.tsx'
import { Icon } from './icon.tsx'
import { LinkNames } from './link-names.tsx'
import { Page } from './page.tsx'
import { RecordCards } from './record-cards.tsx'
import { RecordForm, type RecordFormProps } from './record-form.tsx'
import { RecordPanel } from './record-panel.tsx'
import { RecordTable } from './record-table.tsx'
import { Refusal, TryAgain } from './refusal.tsx'
import type { Applies } from './row-actions.tsx'
import { SortMenu } from './sort-menu.tsx'
import { StateTabs } from './state-tabs.tsx'
import type { Values } from './value.tsx'
import './list-screen.css'

/** What an app put in the place of the usual parts. */
export interface ListParts {
  readonly values: Values
  readonly applies: Applies | undefined
  readonly Form: ComponentType<RecordFormProps>
}

interface Props<Op extends ListOperation> {
  /** The list it shows, such as `crm.ListDeal`. */
  of: Op
  /** Draws a value your own way, in its column and in the record. */
  values?: { readonly [Name in keyof ItemOf<Op>]?: (record: ItemOf<Op>) => ReactNode }
  /** Hides a one-click action, such as `win`, on records where it makes no sense. */
  applies?: (action: string, record: ItemOf<Op>) => boolean
  /** Takes the place of the form to add and edit. */
  Form?: ComponentType<RecordFormProps>
}

/** The page of any model: its records, one of them beside the list, and all you may do with them. */
export function ListScreen<Op extends ListOperation>({
  of,
  values = {},
  applies,
  Form = RecordForm,
}: Props<Op>) {
  const model = useModelOf(of)
  if (!model) {
    return (
      <Page title="Not for you">
        <p className="list-note">Your role may not see this page.</p>
      </Page>
    )
  }
  return <Records model={model} parts={{ values: values as Values, applies, Form }} />
}

/** How much room a row needs, in pixels. With less, each record is a small card. */
const leastForRows = 620
const titleWidth = 230
const columnWidth = 125
const buttonWidth = 80

/** The columns that fit beside the title. Where a record stands always does. */
const fittingColumns = ({ columns, state }: Model, width: number, buttons: number): ReadonlyArray<Field> => {
  const room = Math.max(1, Math.floor((width - titleWidth - buttons * buttonWidth) / columnWidth))
  if (columns.length <= room) return columns
  const others = columns.filter((field) => field !== state).slice(0, state ? room - 1 : room)
  return columns.filter((field) => field === state || others.includes(field))
}

function Records({ model, parts }: { model: Model; parts: ListParts }) {
  const { opened, query } = useAddress()
  const page = pageOf(model)
  const place = { page, query }
  const { filters, state, sort } = readQuery(model, query)
  const { items, problem, hasMore, more } = useList(model.list, {
    where: { ...filters, ...state },
    orderBy: { [sort.by]: sort.direction },
  })
  const records = items as ReadonlyArray<Saved> | undefined
  const counts = useCounts(model, filters, items)
  const body = useRef<HTMLDivElement>(null)
  const width = useWidth(body)
  const hasRoomBeside = useMedia('(min-width: 75rem)')
  const hasPointer = useMedia('(hover: hover)')

  const one = oneOf(model)
  const close = () => {
    goTo(place)
    // The keyboard goes on where it was, once the record is gone from beside the list.
    if (opened) requestAnimationFrame(() => document.getElementById(opened)?.focus())
  }
  const list = { model, records: records ?? [], parts, place, opened: opened === 'new' ? undefined : opened }
  const { create } = model
  // A finger opens the record for them, and beside an open record there is less room.
  const rowButtons = hasPointer && !list.opened ? model.actions.length : 0
  const filterCount = Object.keys(filters).length
  const isNarrowed = filterCount + Object.keys(state).length > 0
  return (
    <Page
      title={pageName(model)}
      note={model.state ? undefined : counts.all?.toLocaleString('en-US')}
      actions={
        create && (
          <Button look="strong" onClick={() => goTo({ ...place, opened: 'new' })}>
            <Icon name="plus" />
            Add {one}
          </Button>
        )
      }
      side={
        list.opened && (
          <RecordPanel
            key={list.opened}
            model={model}
            id={list.opened}
            known={records?.find(({ id }) => id === opened)}
            parts={parts}
            hasRoomBeside={hasRoomBeside}
            onClose={close}
          />
        )
      }
    >
      <div className="list-tools">
        {model.state && <StateTabs state={model.state} counts={counts} place={place} />}
        <div className="list-menus">
          <FilterMenu model={model} place={place} count={filterCount} />
          <SortMenu model={model} place={place} sort={sort} />
        </div>
      </div>
      <div ref={body}>
        {problem && (
          <Refusal problem={problem}>
            <TryAgain />
          </Refusal>
        )}
        {!records && !problem && <p className="list-note list-loading">Loading</p>}
        {records?.length === 0 && <NoRecords model={model} isNarrowed={isNarrowed} />}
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
      {opened === 'new' && create && (
        <Dialog title={`Add ${one}`} onClose={() => goInstead(place)}>
          <parts.Form
            change={create}
            submit={`Add ${one}`}
            // It opens beside the list, so nobody has to look for what they just added.
            onDone={({ id }) => goInstead({ ...place, opened: id })}
          />
        </Dialog>
      )}
    </Page>
  )
}

function NoRecords({ model, isNarrowed }: { model: Model; isNarrowed: boolean }) {
  const many = manyOf(model)
  return (
    <div className="list-empty">
      <h2>{isNarrowed ? `No ${many} match` : `No ${many} yet`}</h2>
      {isNarrowed && <a href={linkTo({ page: pageOf(model) })}>Show all {many}</a>}
      {!isNarrowed && model.create && <p>Add your first one, and it shows up here.</p>}
    </div>
  )
}
