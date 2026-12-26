import type { Field, Model, Saved } from '@ta-sdk/react'
import { capital, oneOf } from './words.ts'

const dayLong = 86_400_000

/** Near dates say their weekday, far ones their year, so nobody has to guess which March it was. */
const sayDay = (day: string) => {
  const at = new Date(`${day}T00:00:00Z`)
  const isNear = Math.abs(at.getTime() - Date.now()) < 180 * dayLong
  return at.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
    ...(isNear ? { weekday: 'short' } : { year: 'numeric' }),
  })
}

const sayMoment = (moment: string) => {
  const at = new Date(moment)
  const isThisYear = at.getFullYear() === new Date().getFullYear()
  return at.toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    ...(isThisYear ? {} : { year: 'numeric' }),
  })
}

/** `moment` as the clock of this person shows it, such as `2027-01-02T22:00`. */
export const onClock = (moment: string): string => {
  const at = new Date(moment)
  return new Date(at.getTime() - at.getTimezoneOffset() * 60_000).toISOString().slice(0, 16)
}

/** Every digit it has. Without the option, a small number such as 0.0004 reads as 0. */
export const sayNumber = (value: number): string =>
  value.toLocaleString('en-US', { maximumSignificantDigits: 17 })

const sayAddress = (address: string) => address.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '')

const isNothing = (value: unknown) => value === null || value === undefined || value === ''

/** One value as a person would write it. Empty when there is none. */
export const textOf = (value: unknown, { type }: Pick<Field, 'type'>): string => {
  if (isNothing(value)) return ''
  switch (type) {
    case 'boolean':
      return value ? 'Yes' : 'No'
    case 'integer':
    case 'number':
      return sayNumber(Number(value))
    case 'date':
      return sayDay(String(value))
    case 'datetime':
      return sayMoment(String(value))
    case 'url':
      return sayAddress(String(value))
    case 'oneOf':
      return capital(String(value))
    default:
      return String(value)
  }
}

/** What people call a record, such as `Booking system`. */
export const nameOf = (model: Model, record: Saved): string => {
  const name = model.title ? textOf(record[model.title.name], model.title) : ''
  return name || `This ${oneOf(model)}`
}

const steps = [
  ['hour', 3_600_000],
  ['minute', 60_000],
] as const

const ago = new Intl.RelativeTimeFormat('en-US', { numeric: 'auto' })

/** How long ago, such as `3 days ago`, to stand by itself. After a month, the date. */
export const sayAgo = (moment: unknown): string => {
  const at = new Date(String(moment))
  const passed = Date.now() - at.getTime()
  const day = onClock(at.toISOString()).slice(0, 10)
  if (passed > 30 * dayLong) return sayDay(day)
  // Yesterday is the day before today, and not any moment 24 to 48 hours ago.
  const today = onClock(new Date().toISOString()).slice(0, 10)
  const days = (Date.parse(today) - Date.parse(day)) / dayLong
  if (passed >= dayLong) return capital(ago.format(-days, 'day'))
  const [unit, long] = steps.find(([, size]) => passed >= size) ?? []
  return unit ? capital(ago.format(-Math.floor(passed / long!), unit)) : 'Just now'
}
