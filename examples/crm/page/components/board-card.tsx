import type { Field, Model, Problem, Saved } from '@ta-sdk/react'
import { linkTo } from '../lib/address.ts'
import type { Move } from '../lib/moves.ts'
import { nameOf, textOf } from '../lib/values.ts'
import { labelOf, verbOf } from '../lib/words.ts'
import { Button } from './button.tsx'
import { Icon } from './icon.tsx'
import type { ListPlace } from './list-screen.tsx'
import { Menu } from './menu.tsx'
import { Refusal } from './refusal.tsx'
import { State } from './state.tsx'
import { Value, type Values } from './value.tsx'

interface Props {
  model: Model
  record: Saved
  /** What stands under its name. */
  facts: ReadonlyArray<Field>
  values: Values
  place: ListPlace
  isOpen: boolean
  isMoving: boolean
  moves: ReadonlyArray<Move>
  problem: Problem | undefined
  onMove: (move: Move) => void
  onDrag: (isDragged: boolean) => void
  onCloseProblem: () => void
}

/** One record on the board. The pointer drags it, and its menu does the same for a finger or the keyboard. */
export function BoardCard({ model, record, facts, values, place, moves, problem, ...props }: Props) {
  const name = nameOf(model, record)
  const canMove = moves.length > 0
  return (
    <li
      className="board-card"
      draggable={canMove}
      data-open={props.isOpen || undefined}
      aria-busy={props.isMoving || undefined}
      onDragStart={({ dataTransfer }) => {
        dataTransfer.effectAllowed = 'move'
        dataTransfer.setData('text/plain', name)
        props.onDrag(true)
      }}
      onDragEnd={() => props.onDrag(false)}
    >
      <div className="board-card-top">
        <a id={record.id} draggable={false} href={linkTo({ ...place, opened: record.id })}>
          {name}
        </a>
        {canMove && <MoveMenu name={name} moves={moves} onMove={props.onMove} />}
      </div>
      <dl>
        {facts
          .filter((field) => textOf(record[field.name], field) !== '')
          .map((field) => (
            <div key={field.name}>
              <dt className="only-heard">{labelOf(field)}</dt>
              <dd>
                <Value field={field} record={record} values={values} />
              </dd>
            </div>
          ))}
      </dl>
      {problem && <Refusal problem={problem} onClose={props.onCloseProblem} />}
    </li>
  )
}

function MoveMenu({ name, moves, onMove }: Pick<Props, 'moves' | 'onMove'> & { name: string }) {
  return (
    <Menu
      button={(menu) => (
        <Button look="bare" className="square" popoverTarget={menu} aria-label={`Move ${name}`}>
          <Icon name="move" />
        </Button>
      )}
    >
      <div className="board-moves">
        {moves.map((move) => (
          <Button key={move.action.key} look="bare" data-closes onClick={() => onMove(move)}>
            {verbOf(move.action)}
            {move.to !== null && <State value={move.to} />}
          </Button>
        ))}
      </div>
    </Menu>
  )
}
