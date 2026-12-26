import { type Change, type Field, type Model, type Saved, useList, useOffered } from '@ta-sdk/react'
import { type ReactNode, useEffect, useRef, useState } from 'react'
import { linkTo } from '../lib/address.ts'
import { pageName, pageOf, usePageModels } from '../lib/pages.ts'
import { nameOf, sayAgo } from '../lib/values.ts'
import { labelOf, oneOf, verbOf } from '../lib/words.ts'
import { ActionButton } from './action-button.tsx'
import { Button } from './button.tsx'
import { Dialog } from './dialog.tsx'
import { Icon } from './icon.tsx'
import { LinkNames } from './link-names.tsx'
import type { ListParts } from './list-screen.tsx'
import { Refusal, TryAgain } from './refusal.tsx'
import { RowActions } from './row-actions.tsx'
import { State } from './state.tsx'
import { Value } from './value.tsx'

interface Props {
  model: Model
  id: string
  /** The record as the list has it, so that it opens at once. */
  known: Saved | undefined
  parts: ListParts
  /** Without room beside the list, it covers the page. */
  hasRoomBeside: boolean
  onClose: () => void
}

/** Everything about one record, and everything this person may do with it. */
export function RecordPanel({ model, id, known, parts, hasRoomBeside, onClose }: Props) {
  const [filling, setFilling] = useState<Change>()
  const [isBeside, setBeside] = useState(hasRoomBeside)
  // Moving it draws it anew. An open form waits for that, so turning a tablet loses no typing.
  if (!filling && isBeside !== hasRoomBeside) setBeside(hasRoomBeside)
  // Its own question, because a change can take the record out of the list beside it.
  const { items, problem } = useList(model.list, { where: { id }, limit: 1 })
  const record: Saved | undefined = items || problem ? items?.[0] : known
  const isGone = items?.length === 0 || problem?.code === 'InvalidInput'
  const titleWithout = isGone ? `This ${oneOf(model)} is not there` : 'Loading'
  const title = record ? nameOf(model, record) : titleWithout
  const Frame = isBeside ? Beside : Over
  return (
    <Frame title={title} onClose={onClose}>
      {isGone && <p>Somebody may have deleted it, or you may not see it.</p>}
      {!isGone && problem && (
        <Refusal problem={problem}>
          <TryAgain />
        </Refusal>
      )}
      {!record && filling && <p role="alert">Your unsaved changes were discarded.</p>}
      {record && (
        <Record
          model={model}
          record={record}
          parts={parts}
          filling={filling}
          onFill={setFilling}
          onDeleted={onClose}
        />
      )}
    </Frame>
  )
}

interface FrameProps {
  title: string
  onClose: () => void
  children: ReactNode
}

function Over(props: FrameProps) {
  return <Dialog look="side" {...props} />
}

/** Stands beside the list, which stays usable. */
function Beside({ title, onClose, children }: FrameProps) {
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => heading.current?.focus({ preventScroll: true }), [])
  return (
    <aside
      className="record-beside"
      aria-label={title}
      onKeyDown={({ key, defaultPrevented, target }) => {
        // Escape in a window over the page closes only that window.
        const isInDialog = (target as Element).closest('dialog')
        if (key === 'Escape' && !defaultPrevented && !isInDialog) onClose()
      }}
    >
      <header className="dialog-top">
        <h2 ref={heading} tabIndex={-1}>
          {title}
        </h2>
        <Button look="bare" className="square" aria-label="Close" onClick={onClose}>
          <Icon name="close" />
        </Button>
      </header>
      {children}
    </aside>
  )
}

interface RecordProps {
  model: Model
  record: Saved
  parts: ListParts
  /** What has its form open. */
  filling: Change | undefined
  onFill: (change: Change | undefined) => void
  onDeleted: () => void
}

function Record({ model: seen, record, parts, filling, onFill, onDeleted }: RecordProps) {
  const model = useOffered(seen, record)
  const { Form, values, applies } = parts
  const { title, state, fields, actions } = model
  const facts = fields.filter((field) => field !== title && field !== state)
  const name = nameOf(model, record)
  const others = usePageModels().pages.flatMap((other) =>
    other.fields.filter(({ of }) => of === model.name).map((field) => ({ other, field })),
  )
  return (
    <div className="record">
      {(state || actions.length > 0) && (
        <div className="record-actions">
          {state && <Value field={state} record={record} isState values={values} />}
          <RowActions model={model} record={record} applies={applies} />
        </div>
      )}
      <LinkNames fields={facts} records={[record]}>
        <dl>
          {facts.map((field) => (
            <div key={field.name}>
              <dt>{labelOf(field)}</dt>
              <dd>
                <Value field={field} record={record} values={values} />
              </dd>
            </div>
          ))}
          <div>
            <dt>Added</dt>
            <dd>{sayAgo(record['createdAt'])}</dd>
          </div>
        </dl>
      </LinkNames>
      {others.map(({ other, field }) => (
        <PointingHere key={`${other.name} ${field.name}`} model={other} field={field} id={record.id} />
      ))}
      <Changes model={model} record={record} applies={applies} onFill={onFill} onDeleted={onDeleted} />
      {filling && (
        <Dialog title={`${verbOf(filling)} ${name}`} onClose={() => onFill(undefined)}>
          <Form
            change={filling}
            record={record}
            submit={filling.key === 'update' ? 'Save' : verbOf(filling)}
            onDone={() => onFill(undefined)}
          />
        </Dialog>
      )}
    </div>
  )
}

interface ChangesProps extends Omit<RecordProps, 'parts' | 'filling'> {
  applies: ListParts['applies']
}

/** Edit, anything else with a form, and delete. Delete asks once more. */
export function Changes({ model, record, applies = () => true, onFill, onDeleted }: ChangesProps) {
  const { remove } = model
  const forms = model.forms.filter(({ key }) => key === 'update' || applies(key, record))
  const [isSure, setSure] = useState(false)
  if (isSure && remove) {
    const isForGood = remove.kind === 'delete'
    return (
      <div className="record-changes">
        <p>{isForGood ? 'This cannot be undone.' : 'It can be brought back later.'}</p>
        <ActionButton action={remove} record={record} look="danger" onDone={onDeleted}>
          {isForGood ? 'Delete for good' : 'Delete'}
        </ActionButton>
        <Button look="bare" onClick={() => setSure(false)}>
          Keep it
        </Button>
      </div>
    )
  }
  return (
    <div className="record-changes">
      {forms.map((form) => (
        <Button key={form.key} onClick={() => onFill(form)}>
          {verbOf(form)}
        </Button>
      ))}
      {remove && (
        <Button look="bare" onClick={() => setSure(true)}>
          Delete
        </Button>
      )}
    </div>
  )
}

const mostShown = 5

/** Records of another model that point to this one, such as the deals of a company. */
function PointingHere({ model, field, id }: { model: Model; field: Field; id: string }) {
  const { items, hasMore, problem } = useList(model.list, {
    where: { [field.name]: id },
    orderBy: { createdAt: 'desc' },
    limit: mostShown,
  })
  const records = (items ?? []) as ReadonlyArray<Saved>
  if (records.length === 0 && !problem) return null
  const page = pageOf(model)
  return (
    <section className="pointing-here">
      <h3>{pageName(model)}</h3>
      {problem && (
        <Refusal problem={problem}>
          <TryAgain />
        </Refusal>
      )}
      <ul>
        {records.map((record) => (
          <li key={record.id}>
            <a href={linkTo({ page, opened: record.id })}>{nameOf(model, record)}</a>
            {model.state && <State value={String(record[model.state.name])} />}
          </li>
        ))}
      </ul>
      {hasMore && <a href={linkTo({ page, query: { [field.name]: id } })}>Show all</a>}
    </section>
  )
}
