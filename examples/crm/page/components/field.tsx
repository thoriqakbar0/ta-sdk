import { type ReactNode, useId } from 'react'
import './field.css'

/** What an input needs so that its label, hint and mistake are read out with it. */
export interface InputProps {
  readonly id: string
  readonly name: string
  readonly 'aria-invalid': boolean
  readonly 'aria-describedby': string
}

interface Props {
  name: string
  label: string
  hint?: string | undefined
  /** What is wrong with it. It takes the place of the hint. */
  mistake?: string | undefined
  children: (input: InputProps) => ReactNode
}

/** A label, whatever a person fills in, and a line under it. */
export function Field({ name, label, hint, mistake, children }: Props) {
  const id = useId()
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {children({ id, name, 'aria-invalid': Boolean(mistake), 'aria-describedby': `${id}-hint` })}
      <span className="field-hint" id={`${id}-hint`} data-wrong={Boolean(mistake) || undefined}>
        {mistake ?? hint}
      </span>
    </div>
  )
}
