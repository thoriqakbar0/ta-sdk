import type { InputField, Saved } from '@ta-sdk/react'

/** A moment as the clock of this person shows it, which is what the browser's own input takes. */
const onClock = (moment: string) => {
  const at = new Date(moment)
  return new Date(at.getTime() - at.getTimezoneOffset() * 60_000).toISOString().slice(0, 16)
}

/** What an input holds for a value. Empty when there is none. */
export const typedFrom = ({ type }: Pick<InputField, 'type'>, value: unknown): string => {
  if (value === null || value === undefined) return ''
  return type === 'datetime' ? onClock(String(value)) : String(value)
}

/** The value the app takes for what was typed. A wrong number is `NaN`, which the app refuses by name. */
const valueFrom = ({ type }: InputField, typed: string): unknown => {
  switch (type) {
    case 'integer':
    case 'number':
      return Number(typed.replaceAll(/[\s,]/g, ''))
    case 'boolean':
      return typed === 'true'
    case 'datetime':
      return new Date(typed).toISOString()
    default:
      return typed
  }
}

export interface Filled {
  readonly values: Readonly<Record<string, unknown>>
  /** What is missing, by the name of the field. */
  readonly mistakes: Readonly<Record<string, string>>
}

/**
 * Reads what was typed as the values an operation takes. `record` is the one the form opened
 * with: a value that is still the same is left out, so it cannot undo what somebody else changed.
 */
export const readTyped = (
  inputs: ReadonlyArray<InputField>,
  typed: Readonly<Record<string, string>>,
  record?: Saved,
): Filled => {
  const values: Record<string, unknown> = {}
  const mistakes: Record<string, string> = {}
  for (const input of inputs) {
    const { name, nullable, required } = input
    const text = (typed[name] ?? '').trim()
    const before = typedFrom(input, record?.[name])
    if (record && !required && text === before) continue
    if (text !== '') values[name] = valueFrom(input, text)
    else if (nullable) values[name] = null
    // A value that is there can be changed, and only a nullable one can be emptied.
    else if (required || before !== '') mistakes[name] = 'Fill this in.'
  }
  return { values, mistakes }
}

/** What a person has to know before they type. Whether it is optional comes first. */
export const hintOf = ({ type, nullable, required, min, max }: InputField, isNew: boolean): string => {
  if (nullable || (isNew && !required)) return 'Optional'
  if (type === 'url') return 'Starts with https://'
  // An end that is not named is only refused, so a hint would just be noise.
  if (min === undefined || max === undefined || min === max) return ''
  const isNumber = type === 'integer' || type === 'number'
  if (isNumber) return `${min.toLocaleString('en-US')} to ${max.toLocaleString('en-US')}`
  return min > 1 ? `${min} to ${max} characters` : ''
}
