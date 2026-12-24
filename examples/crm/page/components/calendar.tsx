import { type Field, type Model, type Saved, useList } from '@ta-sdk/react'
import { type CSSProperties, useEffect, useRef, useState } from 'react'
import { linkTo } from '../lib/address.ts'
import { useCounts } from '../lib/counts.ts'
import {
  afterMonday,
  dayOf,
  daysOfMonth,
  isDated,
  moveMonth,
  rangeOf,
  readMonth,
  sayDate,
  today,
} from '../lib/days.ts'
import { withValue } from '../lib/list-query.ts'
import { nameOf } from '../lib/values.ts'
import { useWidth } from '../lib/width.ts'
import { capital, labelOf, manyOf, oneOf } from '../lib/words.ts'
import { Button } from './button.tsx'
import { Icon } from './icon.tsx'
import type { ListPlace, ViewProps } from './list-screen.tsx'
import { Refusal, TryAgain } from './refusal.tsx'
import { toneOf } from './state.tsx'
import './calendar.css'

interface Props extends ViewProps {
  /** The name of the date that places a record. Without it, the first date of the model does. */
  by?: string
}

/** One month of records, each on its day. */
export function Calendar({ by, ...props }: Props) {
  const dates = props.model.fields.filter(isDated)
  const field = by === undefined ? dates[0] : dates.find(({ name }) => name === by)
  return field && <Month {...props} field={field} />
}

/** How much room seven days beside each other need, in pixels. With less, the days are a list. */
const leastForWeeks = 620
const atOnce = 250

function Month({ model, place, query, opened, onShown, field }: ViewProps & { field: Field }) {
  const month = readMonth(place.query['month'])
  const days = daysOfMonth(month)
  const { items, problem, hasMore, more } = useList(model.list, {
    where: { ...query.filters, ...query.state, [field.name]: rangeOf(field, days[0]!, days.at(-1)!) },
    orderBy: { [field.name]: 'asc' },
    limit: atOnce,
  })
  const records = items as ReadonlyArray<Saved> | undefined
  const body = useRef<HTMLDivElement>(null)
  const width = useWidth(body)
  useEffect(() => onShown(records), [onShown, records])

  const byDay = Map.groupBy(records ?? [], (record) => dayOf(record[field.name], field))
  const list = { model, field, days, byDay, place, opened }
  const many = manyOf(model)
  return (
    <div ref={body}>
      <MonthBar month={month} place={place} />
      {problem && (
        <Refusal problem={problem}>
          <TryAgain />
        </Refusal>
      )}
      {!records && !problem && <p className="list-note list-loading">Loading</p>}
      {records?.length === 0 && <p className="list-note">No {many} in this month.</p>}
      {width >= leastForWeeks && <Weeks {...list} />}
      {width > 0 && width < leastForWeeks && <DayList {...list} />}
      {hasMore && (
        <p className="list-more">
          Later {many} of this month are not shown yet. <Button onClick={more}>Show more</Button>
        </p>
      )}
      <p className="calendar-note">
        By the date “{labelOf(field)}”. {field.nullable && <WithoutDate {...{ model, field, query }} />}
      </p>
    </div>
  )
}

function MonthBar({ month, place }: { month: string; place: ListPlace }) {
  const linkFor = (to: string | undefined) =>
    linkTo({ page: place.page, query: withValue(place.query, 'month', to) })
  const [before, after] = [linkFor(moveMonth(month, -1)), linkFor(moveMonth(month, 1))]
  return (
    <header className="calendar-bar">
      <a className="button square" data-look="bare" href={before} aria-label="Month before">
        <Icon name="before" />
      </a>
      <a className="button square" data-look="bare" href={after} aria-label="Month after">
        <Icon name="after" />
      </a>
      <h2 aria-live="polite">{sayDate(`${month}-01`, { month: 'long', year: 'numeric' })}</h2>
      {month !== readMonth(undefined) && (
        <a className="button" href={linkFor(undefined)}>
          This month
        </a>
      )}
    </header>
  )
}

/** A record without a date is on no day, so the calendar says how many there are. */
function WithoutDate({ model, field, query }: Pick<ViewProps, 'model' | 'query'> & { field: Field }) {
  const { counts } = useCounts(model, [{ ...query.filters, ...query.state, [field.name]: null }])
  const count = counts?.[0] ?? 0
  if (count === 0) return null
  const have = count === 1 ? `${oneOf(model)} has` : `${manyOf(model)} have`
  return `${count.toLocaleString('en-US')} ${have} no date.`
}

interface DaysProps {
  model: Model
  field: Field
  days: ReadonlyArray<string>
  byDay: ReadonlyMap<string | undefined, ReadonlyArray<Saved>>
  place: ListPlace
  opened: string | undefined
}

const weekdays = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
const fitsInDay = 3

function Weeks({ days, byDay, ...props }: DaysProps) {
  const [unfolded, setUnfolded] = useState<string>()
  return (
    <div className="calendar-weeks">
      {weekdays.map((name) => (
        <b key={name} aria-hidden="true">
          {name}
        </b>
      ))}
      <ol style={{ '--before': afterMonday(days[0]!) + 1 } as CSSProperties}>
        {days.map((day) => {
          const all = byDay.get(day) ?? []
          const isFolded = all.length > fitsInDay && unfolded !== day
          const shown = isFolded ? all.slice(0, fitsInDay - 1) : all
          return (
            <li key={day} data-today={day === today() || undefined}>
              <DayName day={day} short />
              <Records {...props} records={shown} />
              {isFolded && (
                <Button look="bare" onClick={() => setUnfolded(day)}>
                  {all.length - shown.length} more
                </Button>
              )}
            </li>
          )
        })}
      </ol>
    </div>
  )
}

function DayList({ days, byDay, ...props }: DaysProps) {
  return (
    <ol className="calendar-days">
      {days
        .filter((day) => byDay.has(day))
        .map((day) => (
          <li key={day} data-today={day === today() || undefined}>
            <DayName day={day} />
            <Records {...props} records={byDay.get(day)!} />
          </li>
        ))}
    </ol>
  )
}

function DayName({ day, short = false }: { day: string; short?: boolean }) {
  const name = sayDate(day, { weekday: 'long', month: 'long', day: 'numeric' })
  if (!short) return <time dateTime={day}>{day === today() ? `Today, ${name}` : name}</time>
  return (
    <time dateTime={day}>
      <span aria-hidden="true">{Number(day.slice(-2))}</span>
      <span className="only-heard">{name}</span>
    </time>
  )
}

const timeOf = (moment: unknown) =>
  new Date(String(moment)).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })

type RecordsProps = Omit<DaysProps, 'days' | 'byDay'> & { records: ReadonlyArray<Saved> }

function Records({ model, field, place, opened, records }: RecordsProps) {
  const { state } = model
  return records.map((record) => {
    const stands = state && record[state.name]
    return (
      <a
        key={record.id}
        id={record.id}
        className="calendar-record"
        data-tone={toneOf(stands)}
        data-open={record.id === opened || undefined}
        href={linkTo({ ...place, opened: record.id })}
      >
        {field.type === 'datetime' && <small>{timeOf(record[field.name])} </small>}
        {nameOf(model, record)}
        {/* The colour alone would not say it to everybody. */}
        {Boolean(stands) && <small className="calendar-state"> {capital(String(stands))}</small>}
      </a>
    )
  })
}
