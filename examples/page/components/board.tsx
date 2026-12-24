import { type Field, type Model, type Saved, useList } from '@ta-sdk/react'
import { useEffect, useState } from 'react'
import { statesOf, useStateCounts } from '../lib/counts.ts'
import type { ListQuery } from '../lib/list-query.ts'
import { type Move, movesFor, movesOf } from '../lib/moves.ts'
import { useMoving } from '../lib/moving.ts'
import { useTold } from '../lib/problems.ts'
import { drawSum, sayEmpty, type Sum, summedField, useStateSums } from '../lib/sums.ts'
import { nameOf } from '../lib/values.ts'
import { capital, labelOf, manyOf, oneOf, verbOf } from '../lib/words.ts'
import { BoardCard } from './board-card.tsx'
import { BoardColumn } from './board-column.tsx'
import { Dialog } from './dialog.tsx'
import { LinkNames } from './link-names.tsx'
import type { ViewProps } from './list-screen.tsx'
import { NoRecords } from './no-records.tsx'
import { Refusal } from './refusal.tsx'
import './board.css'

/** The records in a column for each state. Moving a card runs the action of the model that leads there. */
export function Board(props: ViewProps) {
  const { state } = props.model
  return state && <Columns {...props} state={state} />
}

const cardsAtOnce = 25
const factsOnCard = 3

/** Each column has pages of its own, so a long one does not hide the cards of another. */
const useColumns = ({ list }: Model, state: Field, { filters, sort }: ListQuery) =>
  // The number of states never changes while the page is open, so the hooks stay in order.
  statesOf(state).map((value) => {
    const { items, ...rest } = useList(list, {
      where: { ...filters, [state.name]: value },
      orderBy: { [sort.by]: sort.direction },
      limit: cardsAtOnce,
    })
    return { value, records: items as ReadonlyArray<Saved> | undefined, ...rest }
  })

/**
 * How many records each column has, and what they add up to if the app asks for it. Then both
 * come from one answer, so that a sum covers just the records counted beside it.
 */
const useColumnNumbers = (model: Model, sum: Sum | undefined, filters: ListQuery['filters']) => {
  const counts = useStateCounts(model, filters)
  const { sums, in: inState, problem } = useStateSums(model, sum, filters)
  useTold(counts.problem)
  useTold(problem)
  const sumIn = (value: string | null) => {
    if (sum && problem) return 'Not added up'
    const its = inState(value)
    return sum && its && drawSum(sum, its.sum)
  }
  const isPartly = sum && sums && sums.empty > 0
  const note = isPartly
    ? `Not every ${oneOf(model)} is in a sum: ${sayEmpty(sums.empty, summedField(model, sum))}.`
    : ''
  return { countIn: (value: string | null) => inState(value)?.count ?? counts.in(value), sumIn, note }
}

function Columns({ model, state, parts, place, query, opened, onShown }: ViewProps & { state: Field }) {
  const columns = useColumns(model, state, query)
  const numbers = useColumnNumbers(model, parts.sum, query.filters)
  const stateLabel = labelOf(state).toLowerCase()
  const nameOfState = (value: unknown) => (value ? capital(String(value)) : `No ${stateLabel}`)
  const [said, setSaid] = useState('')
  const sayMoved = (saved: Saved) =>
    setSaid(`${nameOf(model, saved)}: ${nameOfState(saved[state.name])}`)
  const { move, placed, isMoving, refused, forgive } = useMoving(sayMoved)
  const [drag, setDrag] = useState<{ id: string; moves: ReadonlyArray<Move> }>()
  const [filling, setFilling] = useState<{ record: Saved; move: Move }>()
  /** The card the keyboard was on. In its new column it is drawn anew, and must not lose it. */
  const [toFocus, setToFocus] = useState<string>()

  const records = columns.flatMap((column) => column.records ?? [])
  useEffect(() => onShown(records), [onShown, ...columns.map((column) => column.records)])
  const isOnItsWay = toFocus !== undefined && (isMoving(toFocus) || filling !== undefined)
  useEffect(() => {
    if (!toFocus || isOnItsWay) return
    document.getElementById(toFocus)?.focus()
    setToFocus(undefined)
  }, [toFocus, isOnItsWay])

  const moves = movesOf(model, parts.leadsTo)
  const movesOfCard = (record: Saved) =>
    isMoving(record.id) ? [] : movesFor(moves, record, state.name, parts.applies)
  const start = (record: Saved, chosen: Move) => {
    // What the action needs comes first. Until then the card stays.
    if (chosen.action.inputs.length > 0) setFilling({ record, move: chosen })
    else void move(record, chosen)
  }

  const problem = columns.find((column) => column.problem)?.problem
  useTold(problem)
  if (columns.some((column) => !column.records && !column.problem)) {
    return <p className="list-note list-loading">Loading</p>
  }
  if (records.length === 0) {
    if (problem) return null
    const isNarrowed = Object.keys(query.filters).length > 0
    return <NoRecords model={model} place={place} isNarrowed={isNarrowed} />
  }

  // A card that is gone cannot be dropped any more, also when nobody let go of it yet.
  const dragged = records.find(({ id }) => id === drag?.id)
  const mayMove = ({ action }: Move) => drag?.moves.some((move) => move.action.key === action.key)
  const movesOfDragged = dragged ? movesOfCard(dragged).filter(mayMove) : []
  const facts = model.columns.filter((field) => field !== state).slice(0, factsOnCard)
  // Somebody else deleted these or took them away, so there is no card to say it on.
  const onBoard = new Set(records.map(({ id }) => id))
  const homeless = Object.values(refused).filter(({ record }) => !onBoard.has(record.id))
  return (
    <LinkNames fields={facts} records={records}>
      {homeless.map(({ record, problem }) => (
        <Refusal
          key={record.id}
          problem={{ ...problem, message: `${nameOf(model, record)}: ${problem.message}` }}
          onClose={() => forgive(record.id)}
        />
      ))}
      <p className="only-heard" role="status">
        {said}
      </p>
      {numbers.note && <p className="quiet">{numbers.note}</p>}
      <div className="board" role="group" aria-label={`${capital(manyOf(model))} by ${stateLabel}`}>
        {columns.map(({ value, records: its, hasMore, more }) => {
          const target = movesOfDragged.find(({ to }) => to === value)
          return (
            <BoardColumn
              key={value}
              name={nameOfState(value)}
              state={value}
              count={numbers.countIn(value)}
              sum={numbers.sumIn(value)}
              isRead={its !== undefined}
              drag={dragged && (target ? 'here' : 'not here')}
              onDrop={() => {
                if (dragged && target) start(dragged, target)
                setDrag(undefined)
              }}
              onMore={hasMore ? more : undefined}
            >
              {placed(its ?? [], value).map((record) => (
                <BoardCard
                  key={record.id}
                  model={model}
                  record={record}
                  facts={facts}
                  values={parts.values}
                  place={place}
                  isOpen={record.id === opened}
                  isMoving={isMoving(record.id)}
                  moves={movesOfCard(record)}
                  problem={refused[record.id]?.problem}
                  onMove={(chosen) => {
                    setToFocus(record.id)
                    start(record, chosen)
                  }}
                  onDrag={(moves) => setDrag(moves && { id: record.id, moves })}
                  onCloseProblem={() => forgive(record.id)}
                />
              ))}
            </BoardColumn>
          )
        })}
      </div>
      {filling && (
        <Dialog
          title={`${verbOf(filling.move.action)} ${nameOf(model, filling.record)}`}
          onClose={() => setFilling(undefined)}
        >
          <parts.Form
            change={filling.move.action}
            record={records.find(({ id }) => id === filling.record.id) ?? filling.record}
            submit={verbOf(filling.move.action)}
            onDone={(saved) => {
              sayMoved(saved)
              setFilling(undefined)
            }}
          />
        </Dialog>
      )}
    </LinkNames>
  )
}
