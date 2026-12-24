import type { ComponentProps } from 'react'
import './button.css'

interface Props extends ComponentProps<'button'> {
  /** `strong` is the one thing to do here. `bare` has no edge until you point at it. */
  look?: 'plain' | 'strong' | 'bare' | 'danger'
  /** While something runs. It cannot be clicked twice, and the keyboard keeps its place. */
  isBusy?: boolean
}

export function Button({ look = 'plain', isBusy = false, onClick, className = '', ...props }: Props) {
  return (
    <button
      type="button"
      {...props}
      className={`button ${className}`}
      data-look={look}
      aria-disabled={isBusy || undefined}
      onClick={(event) => {
        if (isBusy) event.preventDefault()
        else onClick?.(event)
      }}
    />
  )
}
