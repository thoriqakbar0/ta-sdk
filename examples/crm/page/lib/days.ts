import type { Field } from '@ta-sdk/react'
import { onClock } from './values.ts'

/** The days are text such as `2027-01-31`, so no time zone can move them. */
const dayLong = 86_400_000

/** Today, by the clock of this person. */
export const today = (): string => onClock(new Date().toISOString()).slice(0, 10)

export const addDays = (day: string, count: number): string =>
  new Date(Date.parse(day) + count * dayLong).toISOString().slice(0, 10)

/** How many days it is after Monday. */
export const afterMonday = (day: string): number => (new Date(day).getUTCDay() + 6) % 7

/** Every day from the first one to the last one. */
export const daysBetween = (first: string, last: string): ReadonlyArray<string> => {
  const count = (Date.parse(last) - Date.parse(first)) / dayLong + 1
  return Array.from({ length: count }, (_, at) => addDays(first, at))
}

/** A day as people say it, such as `Thursday, December 24`. */
export const sayDate = (day: string, options: Intl.DateTimeFormatOptions): string =>
  new Date(day).toLocaleDateString('en-US', { ...options, timeZone: 'UTC' })

/** Whether a calendar or a chart can place records by this field. */
export const isDated = ({ type }: Field) => type === 'date' || type === 'datetime'

/** The day a value falls on, by the clock of this person. `undefined` when there is none. */
export const dayOf = (value: unknown, { type }: Pick<Field, 'type'>): string | undefined => {
  if (typeof value !== 'string') return undefined
  return (type === 'date' ? value : onClock(value)).slice(0, 10)
}

const midnight = (day: string) => new Date(`${day}T00:00`)

/** The filter for everything from the first day to the end of the last one. */
export const rangeOf = ({ type }: Pick<Field, 'type'>, first: string, last: string) => {
  if (type === 'date') return { min: first, max: last }
  const end = midnight(addDays(last, 1)).getTime() - 1
  return { min: midnight(first).toISOString(), max: new Date(end).toISOString() }
}

/** A month such as `2027-01`, or this one when the text is none. */
export const readMonth = (text: string | undefined): string =>
  text && /^[12]\d{3}-(0[1-9]|1[0-2])$/.test(text) ? text : today().slice(0, 7)

export const moveMonth = (month: string, by: number): string => {
  const [year, at] = month.split('-').map(Number)
  return new Date(Date.UTC(year!, at! - 1 + by, 1)).toISOString().slice(0, 7)
}

export const daysOfMonth = (month: string): ReadonlyArray<string> =>
  daysBetween(`${month}-01`, addDays(`${moveMonth(month, 1)}-01`, -1))
