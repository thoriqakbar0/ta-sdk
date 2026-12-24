import type { Change, InputField } from '@ta-sdk/react'
import { hintOf, needsLines, typedFrom } from '../lib/form.ts'
import { capital, labelOf } from '../lib/words.ts'
import { Choice } from './choice.tsx'
import { Field, type InputProps } from './field.tsx'
import { LinkSelect } from './link-select.tsx'

/** The browser's own input for each type. Numbers are typed as text, so that `12,000` works too. */
const inputTypes: Readonly<Record<string, string>> = {
  email: 'email',
  url: 'url',
  date: 'date',
  datetime: 'datetime-local',
}
const mostSideBySide = 4

interface Props {
  field: InputField
  /** What it is filled in for. */
  change: Change
  /** What it holds now. */
  value: unknown
  /** Whether what they leave blank is left to the app, as in anything but an edit. */
  isNew: boolean
  mistake?: string | undefined
}

/** The right input for one field of a model. */
export function FieldInput({ field, change, value, isNew, mistake }: Props) {
  const { name, type, nullable, required } = field
  const start = typedFrom(field, value)
  const about = { name, label: labelOf(field), hint: hintOf(field, isNew), mistake }
  const options = optionsOf(field)

  if (options && options.length <= mostSideBySide) {
    const all: typeof options = nullable ? [...options, ['', 'None']] : options
    // The app may fill this in by itself, and only it knows with what. `None` would say it stays empty.
    const isLeftToApp = isNew && !required
    return <Choice {...about} start={isLeftToApp ? undefined : start} options={all} />
  }
  const draw = (input: InputProps) => {
    if (type === 'id') {
      return <LinkSelect field={field} change={change} none="Choose" input={input} start={start} />
    }
    if (options) {
      return (
        <select {...input} defaultValue={start}>
          <option value="">Choose</option>
          {options.map(([option, label]) => (
            <option key={option} value={option}>
              {label}
            </option>
          ))}
        </select>
      )
    }
    if (needsLines(field, value)) return <textarea rows={4} {...input} defaultValue={start} />
    const isNumber = type === 'integer' || type === 'number'
    return (
      <input
        {...input}
        type={inputTypes[type] ?? 'text'}
        inputMode={isNumber ? 'decimal' : undefined}
        autoComplete="off"
        defaultValue={start}
      />
    )
  }
  return <Field {...about}>{draw}</Field>
}

const optionsOf = ({ type, choices }: InputField): ReadonlyArray<readonly [string, string]> | undefined => {
  if (type === 'boolean') return [['true', 'Yes'], ['false', 'No']]
  return choices?.map((choice) => [choice, capital(choice)])
}
