import { Children, type ReactNode, useState } from 'react'
import { Button } from './button.tsx'
import { State } from './state.tsx'

interface Props {
  name: string
  state: string | null
  /** How many the database has, which may be more than the cards here. */
  count: number | undefined
  /** What its records add up to, all of them and not only the cards here. */
  sum: ReactNode
  isRead: boolean
  /** While a card is dragged: whether it may be dropped here. */
  drag: 'here' | 'not here' | undefined
  onDrop: () => void
  onMore: (() => void) | undefined
  children: ReactNode
}

/** One state of the board, with its cards. */
export function BoardColumn({ name, state, count, sum, isRead, drag, onDrop, onMore, children }: Props) {
  const [isOver, setOver] = useState(false)
  const isEmpty = isRead && Children.count(children) === 0
  return (
    <section
      className="board-column"
      aria-label={name}
      data-drag={drag}
      data-over={(isOver && drag === 'here') || undefined}
      onDragOver={(event) => {
        // The browser lets go of a card only where this is called.
        if (drag === 'here') event.preventDefault()
        setOver(true)
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(event) => {
        event.preventDefault()
        setOver(false)
        onDrop()
      }}
    >
      <h2>
        {state === null ? name : <State value={state} />} <small>{count?.toLocaleString('en-US')}</small>
        {sum !== undefined && <small className="board-sum">{sum}</small>}
      </h2>
      <ul>{children}</ul>
      {isEmpty && <p className="board-empty">None</p>}
      {onMore && <Button onClick={onMore}>Show more</Button>}
    </section>
  )
}
