import { type ItemOf, type ListOperation, type Model, type Saved, useOffered } from '@ta-sdk/react'
import { type ComponentType, type ReactNode, useState } from 'react'
import { goInstead, goTo, useAddress } from '../lib/address.ts'
import { useStateCounts } from '../lib/counts.ts'
import { linksToFill, type ListQuery, readQuery } from '../lib/list-query.ts'
import { treesIn, useModelOf, useMyModels, useSessionKey } from '../lib/models.ts'
import type { Applies, LeadsTo } from '../lib/moves.ts'
import { pageName, pageOf } from '../lib/pages.ts'
import { type Sum, summedField, type SumOf } from '../lib/sums.ts'
import { readView, type Views, viewsOf } from '../lib/views.ts'
import { useMedia } from '../lib/width.ts'
import { oneOf } from '../lib/words.ts'
import { Board } from './board.tsx'
import { Button } from './button.tsx'
import { Calendar } from './calendar.tsx'
import { Dialog } from './dialog.tsx'
import { FilterMenu } from './filter-menu.tsx'
import { Icon } from './icon.tsx'
import { Page } from './page.tsx'
import { RecordForm, type RecordFormProps } from './record-form.tsx'
import { RecordList } from './record-list.tsx'
import { RecordPanel } from './record-panel.tsx'
import { SortMenu } from './sort-menu.tsx'
import { StateTabs } from './state-tabs.tsx'
import { Together, Told } from './together.tsx'
import type { Values } from './value.tsx'
import { ViewTabs } from './view-tabs.tsx'

/** What an app put in the place of the usual parts. */
export interface ListParts {
  readonly values: Values
  readonly sum: Sum | undefined
  readonly applies: Applies | undefined
  readonly leadsTo: LeadsTo
  readonly Form: ComponentType<RecordFormProps>
}

/** Where a list is, and how it is filtered. An open record keeps both. */
export interface ListPlace {
  readonly page: string
  readonly query: Readonly<Record<string, string>>
}

/** What a view of the records gets, such as the board. Your own one gets the same. */
export interface ViewProps {
  model: Model
  parts: ListParts
  place: ListPlace
  /** What the address asks for: filters, state and order. */
  query: ListQuery
  /** The id of the record that is open beside it. */
  opened: string | undefined
  /** Takes the records on the screen, so that one of them opens at once. */
  onShown: (records: ReadonlyArray<Saved> | undefined) => void
}

interface Props<Op extends ListOperation> {
  /** The list it shows, such as `crm.ListDeal`. */
  of: Op
  /** Draws a value your own way, wherever a record is shown. */
  values?: { readonly [Name in keyof ItemOf<Op>]?: (record: ItemOf<Op>) => ReactNode }
  /** Adds up a number of the records. Each column of the board says what its own come to. */
  sum?: SumOf<Op>
  /** Hides an action, such as `win`, on records where it makes no sense. */
  applies?: (action: string, record: ItemOf<Op>) => boolean
  /**
   * The state an action with a `run` function leads to, such as `{ win: 'won' }`. Only its code
   * knows that, and the board needs it to move a card there. `null` is no state at all. An
   * action with `set` says it by itself.
   */
  leadsTo?: LeadsTo
  /** Your own component in the place of a view, or `false` to leave that view out. */
  views?: Views
  /** Stands above the records, such as the way down to the branch they belong to. */
  top?: ReactNode
  /** Takes the place of the form to add and edit. */
  Form?: ComponentType<RecordFormProps>
}

/** The page of any model: its records, one of them beside the others, and all you may do with them. */
export function ListScreen<Op extends ListOperation>({
  of,
  values = {},
  sum,
  applies,
  leadsTo = {},
  views = {},
  top,
  Form = RecordForm,
}: Props<Op>) {
  const model = useModelOf(of)
  const { session, key, changed } = useSessionKey()
  if (session.status === 'checking') return null
  if (!model) {
    return (
      <Page title="Not for you">
        <p role="alert" className="list-note">
          Your role may not see this page. Any unsaved changes were discarded.
        </p>
      </Page>
    )
  }
  // The list and the calendar show no sum. Without this, only the board would tell of a mistake in it.
  if (sum) summedField(model, sum)
  const parts = { values: values as Values, sum, applies, leadsTo, Form }
  return (
    <Records
      key={`${key}-${of.operation}`}
      model={model}
      views={views}
      parts={parts}
      top={top}
      changed={changed}
    />
  )
}

const usualViews = { list: RecordList, board: Board, calendar: Calendar }

interface RecordsProps {
  model: Model
  parts: ListParts
  views: Views
  changed: boolean
  top: ReactNode
}

function Records({ model, parts, views, top, changed }: RecordsProps) {
  const { opened, query } = useAddress()
  const page = pageOf(model)
  const place = { page, query }
  const asked = readQuery(model, query, treesIn(useMyModels()))
  const [shown, setShown] = useState<ReadonlyArray<Saved>>()
  const hasRoomBeside = useMedia('(min-width: 75rem)')
  const allViews = viewsOf(model, views)
  const view = readView(allViews, query)
  const counts = useStateCounts(model, asked.filters)
  const View = view && (views[view] || usualViews[view])

  const one = oneOf(model)
  const openedId = opened === 'new' ? undefined : opened
  const close = () => {
    goTo(place)
    // The keyboard goes on where it was, once the record is gone from beside the list.
    if (opened) requestAnimationFrame(() => document.getElementById(opened)?.focus())
  }
  // A list of one branch is where somebody adds a record of it, if they may.
  const inPlace = useOffered(model, query)
  const { create } = model.within && query[model.within.link] ? inPlace : model
  const { state } = model
  return (
    <Page
      title={pageName(model)}
      note={state ? undefined : counts.all?.toLocaleString('en-US')}
      actions={
        create && (
          <Button look="strong" onClick={() => goTo({ ...place, opened: 'new' })}>
            <Icon name="plus" />
            Add {one}
          </Button>
        )
      }
      side={
        openedId && (
          <RecordPanel
            key={openedId}
            model={model}
            id={openedId}
            known={shown?.find(({ id }) => id === openedId)}
            parts={parts}
            hasRoomBeside={hasRoomBeside}
            onClose={close}
          />
        )
      }
    >
      {changed && <p role="status">Your access changed. Any unsaved changes were discarded.</p>}
      {top}
      <div className="list-tools">
        {/* A board has a column for each state. A calendar shows one month, and these count all of them. */}
        {state && view !== 'board' && (
          <StateTabs state={state} counts={view === 'calendar' ? undefined : counts} place={place} />
        )}
        <div className="list-menus">
          <FilterMenu model={model} place={place} count={Object.keys(asked.filters).length} />
          {view !== 'calendar' && <SortMenu model={model} place={place} sort={asked.sort} />}
          <ViewTabs views={allViews} now={view} place={place} />
        </div>
      </div>
      <Together>
        <Told problem={counts.problem} />
        {View && (
          <View
            key={view}
            model={model}
            parts={parts}
            place={place}
            query={asked}
            opened={openedId}
            onShown={setShown}
          />
        )}
      </Together>
      {opened === 'new' && create && (
        <Dialog title={`Add ${one}`} onClose={() => goInstead(place)}>
          <parts.Form
            change={create}
            start={linksToFill(model, query)}
            submit={`Add ${one}`}
            // It opens beside the list, so nobody has to look for what they just added.
            onDone={({ id }) => goInstead({ ...place, opened: id })}
          />
        </Dialog>
      )}
    </Page>
  )
}
