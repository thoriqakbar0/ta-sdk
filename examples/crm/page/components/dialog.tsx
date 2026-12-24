import { type ReactNode, useEffect, useRef } from 'react'
import { Button } from './button.tsx'
import { Icon } from './icon.tsx'
import './dialog.css'

interface Props {
  title: string
  onClose: () => void
  /** `side` comes in from the right and fills the height, for one record on a small screen. */
  look?: 'window' | 'side' | 'find'
  children: ReactNode
}

/** A window over the page. The browser itself keeps the focus inside, and Escape closes it. */
export function Dialog({ title, onClose, look = 'window', children }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const itself = dialog.current!
    if (!itself.open) itself.showModal()
    // The browser picks the Close button, which is first. Somebody who opens a form wants to type.
    itself.querySelector<HTMLElement>('.dialog-body :is(input, select, textarea)')?.focus()
  }, [])
  const close = () => dialog.current?.close()
  return (
    <dialog
      ref={dialog}
      className="dialog"
      data-look={look}
      aria-label={title}
      onClose={({ target, currentTarget }) => {
        // React also tells the dialog around this one, which stays open.
        if (target === currentTarget) onClose()
      }}
    >
      <header className="dialog-top">
        <h2>{title}</h2>
        <Button look="bare" className="square" aria-label="Close" onClick={close}>
          <Icon name="close" />
        </Button>
      </header>
      <div className="dialog-body">{children}</div>
    </dialog>
  )
}
