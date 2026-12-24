import type { InputField, Saved } from '@ta-sdk/react'
import { onClock, sayNumber, textOf } from './values.ts'

const longestLine = 200

/** What an input holds for a value. Empty when there is none. */
export const typedFrom = ({ type }: Pick<InputField, 'type'>, value: unknown): string => {
  if (value === null || value === undefined) return ''
  return type === 'datetime' ? onClock(String(value)) : String(value)
}

/** What a form holds, as text by the name of the field. A locked input, and a choice nobody made, are not in it. */
export type Typed = Readonly<Record<string, string>>

/** What the browser says about an open form. */
export interface FormContent {
  /** What it held before anybody typed. The browser may show a value differently from how it is saved. */
  readonly atFirst: Typed
  readonly now: Typed
  /** Fields with something half typed in them, such as a date without its year. */
  readonly unfinished: ReadonlySet<string>
}

type Read = { readonly value: unknown } | { readonly mistake: string }

const missing = 'Fill this in.'
const notVisible = 'Ask somebody who may see these to choose one.'
const noDate = { mistake: 'Enter a real date.' }

/** Commas and spaces count only between groups of three, because `1,5` may mean one and a half. */
const grouped = /^[+-]?\d{1,3}(?:[,\s]\d{3})+(?:\.\d+)?$/
const plain = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i

const readNumber = (text: string, isWhole: boolean): Read => {
  const digits = grouped.test(text) ? text.replaceAll(/[,\s]/g, '') : text
  const value = Number(digits)
  if (!plain.test(digits)) {
    return { mistake: `Enter a ${isWhole ? 'whole number, such as 1,500' : 'number, such as 1,500 or 1.5'}.` }
  }
  if (isWhole && !Number.isInteger(value)) return { mistake: 'Enter a whole number.' }
  // A larger one would be saved as another number.
  if (Math.abs(value) > Number.MAX_SAFE_INTEGER) return { mistake: 'This number is too large.' }
  return { value }
}

const readMoment = (text: string): Read => {
  const at = new Date(text)
  // A clock that is put forward skips an hour, and then the browser picks another time.
  const isReal = !Number.isNaN(at.getTime()) && onClock(at.toISOString()) === text.slice(0, 16)
  return isReal ? { value: at.toISOString() } : { mistake: 'Enter a real date and time.' }
}

/** The value the app takes for what was typed. */
const readValue = (type: string, text: string): Read => {
  switch (type) {
    case 'integer':
    case 'number':
      return readNumber(text, type === 'integer')
    case 'boolean':
      return { value: text === 'true' }
    case 'date':
      return /^\d{4}-\d\d-\d\d$/.test(text) ? { value: text } : noDate
    case 'datetime':
      return readMoment(text)
    default:
      return { value: text }
  }
}

/** Spaces around one line are slips. In a longer text they may be meant. */
const withoutSlips = (text: string) => {
  const trimmed = text.trim()
  return trimmed.includes('\n') ? text : trimmed
}

/** A value nobody changed. It goes along only when the operation cannot do without. */
const readUntouched = (input: InputField, saved: unknown, isLocked: boolean): Read | undefined => {
  if (!input.required) return undefined
  if (saved !== undefined && saved !== null) return { value: saved }
  if (input.nullable) return { value: null }
  return { mistake: isLocked ? notVisible : missing }
}

const readTouched = ({ type, nullable }: InputField, typed: string): Read => {
  const text = withoutSlips(typed)
  if (text !== '') return readValue(type, text)
  // Only a nullable value can be emptied.
  return nullable ? { value: null } : { mistake: missing }
}

export interface Filled {
  readonly values: Readonly<Record<string, unknown>>
  /** What is wrong, by the name of the field. */
  readonly mistakes: Readonly<Record<string, string>>
}

/**
 * Reads what a person changed, as the values an operation takes, or says what is wrong with it.
 * What they did not touch is left out. So it cannot undo what somebody else changed, clear what
 * this person may not see, or replace what the app fills in by itself.
 *
 * `start` is what the form began with instead of what the record has. It is always sent, as the
 * form shows it, but not where the form cannot show it.
 */
export const readForm = (
  inputs: ReadonlyArray<InputField>,
  { atFirst, now, unfinished }: FormContent,
  record?: Partial<Saved>,
  start: Readonly<Record<string, unknown>> = {},
): Filled => {
  const values: Record<string, unknown> = {}
  const mistakes: Record<string, string> = {}
  for (const input of inputs) {
    const { name, type } = input
    const typed = now[name]
    const isTouched = typed !== undefined && typed !== atFirst[name]
    // Only a link to records this person may not see is locked.
    const isLocked = typed === undefined && type === 'id'
    const started = isLocked ? undefined : start[name]
    let read = readUntouched(input, record?.[name], isLocked)
    if (started !== undefined && started !== null) read = { value: started }
    if (isTouched) read = readTouched(input, typed)
    if (unfinished.has(name)) read = readValue(type, '')
    if (!read) continue
    if ('mistake' in read) {
      mistakes[name] = read.mistake
      continue
    }
    const isAlwaysSent = input.required || name in start || !record
    if (isAlwaysSent || read.value !== record[name]) values[name] = read.value
  }
  return { values, mistakes }
}

/**
 * What to say at a field that somebody else changed while the form was open. A value the form
 * started with is always saved, and any other only when this person changes it.
 */
export const sayMeanwhile = (
  field: InputField,
  opened: Saved | undefined,
  latest: Saved | undefined,
  isStart: boolean,
): string | undefined => {
  const now = latest?.[field.name]
  if (typedFrom(field, now) === typedFrom(field, opened?.[field.name])) return undefined
  const newText = textOf(now, field) || 'nothing'
  const what = field.type === 'id' ? 'chose another one' : `changed this to “${newText}”`
  const then = isStart
    ? 'Saving puts what is shown here in its place.'
    : 'It stays that way unless you change it here.'
  return `Somebody ${what} meanwhile. ${then}`
}

/** Whether a value needs more than one line. One that has lines already must not lose them. */
export const needsLines = ({ type, max = 0 }: Pick<InputField, 'type' | 'max'>, value: unknown): boolean =>
  type === 'text' && (max > longestLine || /[\r\n]/.test(String(value ?? '')))

/** What a person has to know before they type. Whether it is optional comes first. */
export const hintOf = ({ type, nullable, required, min, max }: InputField, isNew: boolean): string => {
  if (nullable || (isNew && !required)) return 'Optional'
  if (type === 'url') return 'Starts with https://'
  // An end that is not named is only refused, so a hint would just be noise.
  if (min === undefined || max === undefined || min === max) return ''
  const isNumber = type === 'integer' || type === 'number'
  if (isNumber) return `${sayNumber(min)} to ${sayNumber(max)}`
  return min > 1 ? `${min} to ${max} characters` : ''
}
