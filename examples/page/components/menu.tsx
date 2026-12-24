import { type MouseEvent, type ReactNode, useId } from 'react'
import './menu.css'

interface Props {
  /** The button. Pass it `popoverTarget`, and the browser opens and closes the menu. */
  button: (popoverTarget: string) => ReactNode
  children: ReactNode
}

/** A small window under a button. Escape, a click outside, a link or anything with `data-closes` closes it. */
export function Menu({ button, children }: Props) {
  const id = useId()
  const closeAfterChoice = ({ target, currentTarget }: MouseEvent<HTMLElement>) => {
    if ((target as Element).closest('a, [data-closes]')) currentTarget.hidePopover()
  }
  return (
    <>
      {button(id)}
      <div id={id} popover="auto" className="menu" onClick={closeAfterChoice}>
        {children}
      </div>
    </>
  )
}
