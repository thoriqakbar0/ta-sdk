import { useId } from 'react'
import './choice.css'

interface Props {
  name: string
  label: string
  options: ReadonlyArray<readonly [value: string, label: string]>
  /** What is chosen already. Leave it out when nothing is. */
  start?: string | undefined
  hint?: string | undefined
  mistake?: string | undefined
}

/** A few options side by side. Nothing is chosen for the person. */
export function Choice({ name, label, options, start, hint, mistake }: Props) {
  const id = useId()
  return (
    <fieldset className="choice" aria-describedby={`${id}-hint`}>
      <legend>{label}</legend>
      <div className="choice-options">
        {options.map(([value, text]) => (
          <label key={value}>
            <input
              type="radio"
              name={name}
              value={value}
              defaultChecked={start === value}
              aria-invalid={Boolean(mistake)}
            />
            {text}
          </label>
        ))}
      </div>
      <span className="field-hint" id={`${id}-hint`} data-wrong={Boolean(mistake) || undefined}>
        {mistake ?? hint}
      </span>
    </fieldset>
  )
}
