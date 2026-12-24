import type { InputField } from '@ta-sdk/react'
import { hintOf, typedFrom } from '../lib/form.ts'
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
const longText = 200

interface Props {
  field: InputField
  /** What it holds now. */
  value: unknown
  isNew: boolean
  mistake?: string | undefined
}

/** The right input for one field of a model. */
export function FieldInput({ field, value, isNew, mistake }: Props) {
  const { name, type, nullable, max = 0 } = field
  const start = typedFrom(field, value)
  const about = { name, label: labelOf(field), hint: hintOf(field, isNew), mistake }
  const options = optionsOf(field)

  if (options && options.length <= mostSideBySide) {
    return <Choice {...about} start={start} options={nullable ? [...options, ['', 'None']] : options} />
  }
  const draw = (input: InputProps) => {
    if (type === 'id') return <LinkSelect field={field} none="Choose" input={input} start={start} />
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
    if (type === 'text' && max > longText) return <textarea rows={4} {...input} defaultValue={start} />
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
