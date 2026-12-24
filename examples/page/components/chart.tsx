import { type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactNode, useRef, useState } from 'react'
import { type Bar, ticksFor } from '../lib/chart.ts'
import { useWidth } from '../lib/width.ts'
import './chart.css'

const say = (value: number) => value.toLocaleString('en-US')

/** Draws a value your own way, such as with its currency. */
type Draw = (value: number) => ReactNode

interface FrameProps {
  title: string
  /** What the numbers cover. A reader takes a chart for everything there is unless it says otherwise. */
  covers: string
  children: ReactNode
}

function Frame({ title, covers, children }: FrameProps) {
  return (
    <section className="chart">
      <h2>{title}</h2>
      <p className="quiet">{covers}</p>
      {children}
    </section>
  )
}

interface NumberProps {
  title: string
  value: number
  draw?: Draw | undefined
  /** Beside the number, such as how many are new. */
  note?: string
  /** Where the records behind it are. */
  link: string
}

/** One number, and a way to what it counts. */
export function NumberChart({ title, value, draw = say, note, link }: NumberProps) {
  return (
    <a className="chart-number" href={link}>
      <span>{title}</span>
      <strong>{draw(value)}</strong>
      {note && <small>{note}</small>}
    </a>
  )
}

interface BarProps extends Omit<FrameProps, 'children'> {
  bars: ReadonlyArray<Bar>
  draw?: Draw | undefined
}

/** Compares a few numbers. Each bar says its own, and leads to the records behind it if it has a link. */
export function BarChart({ bars, draw = say, ...frame }: BarProps) {
  const highest = Math.max(0, ...bars.map(({ value }) => value)) || 1
  return (
    <Frame {...frame}>
      <ul className="chart-bars">
        {bars.map(({ name, value, link }) => {
          const Row = link === undefined ? 'div' : 'a'
          return (
            <li key={name}>
              <Row className="chart-bar" href={link}>
                <span>{name}</span>
                <span className="chart-track" style={{ '--long': value / highest } as CSSProperties} />
                <b>{draw(value)}</b>
              </Row>
            </li>
          )
        })}
      </ul>
    </Frame>
  )
}

export interface Point {
  /** Under the line, such as `Dec 21`. */
  readonly name: string
  /** Beside the value, such as `Dec 21 to 27`. */
  readonly longName: string
  readonly value: number
}

interface LineProps extends Omit<FrameProps, 'children'> {
  points: ReadonlyArray<Point>
  /** What a point is, for the table, such as `Week`. */
  each: string
  /** What the values count, such as `Deals`. */
  what: string
  /** The point that is now, with its name. */
  now?: { readonly at: number; readonly name: string }
}

/** One number over time. */
export function LineChart({ points, each, what, now, ...frame }: LineProps) {
  return (
    <Frame {...frame}>
      <Plot points={points} what={what} now={now} title={frame.title} />
      <details className="chart-table">
        <summary>Show as a table</summary>
        <table>
          <thead>
            <tr>
              <th scope="col">{each}</th>
              <th scope="col">{what}</th>
            </tr>
          </thead>
          <tbody>
            {points.map(({ longName, value }) => (
              <tr key={longName}>
                <th scope="row">{longName}</th>
                <td>{say(value)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </Frame>
  )
}

const high = 180
const room = { top: 20, right: 16, bottom: 24, left: 32 }
/** How much room a name under the line needs, in pixels. */
const nameWidth = 64
/** Half of the note at a point, which stays inside the chart. */
const tipHalf = 70
const steps: Readonly<Record<string, number>> = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1 }

function Plot({ points, what, now, title }: Pick<LineProps, 'points' | 'what' | 'now' | 'title'>) {
  const frame = useRef<HTMLDivElement>(null)
  const width = useWidth(frame)
  const [chosen, setChosen] = useState<number>()
  const last = points.length - 1
  const ticks = ticksFor(Math.max(0, ...points.map(({ value }) => value)))
  const wide = width - room.left - room.right
  const tall = high - room.top - room.bottom
  const across = (at: number) => room.left + (at / Math.max(1, last)) * wide
  const up = (value: number) => high - room.bottom - (value / ticks.at(-1)!) * tall
  const every = Math.ceil((points.length * nameWidth) / Math.max(1, wide))
  const point = chosen === undefined ? undefined : points[chosen]
  const said = points[chosen ?? now?.at ?? last]
  const tipAt = Math.min(width - tipHalf, Math.max(tipHalf, across(chosen ?? 0)))

  const choose = ({ clientX, currentTarget }: PointerEvent<HTMLElement>) => {
    const x = clientX - currentTarget.getBoundingClientRect().left
    const at = Math.round(((x - room.left) / (width - room.left - room.right)) * last)
    setChosen(Math.min(last, Math.max(0, at)))
  }
  const press = (event: KeyboardEvent) => {
    const step = steps[event.key]
    if (!step) return
    event.preventDefault()
    setChosen((at = now?.at ?? last) => Math.min(last, Math.max(0, at + step)))
  }
  return (
    <div
      ref={frame}
      className="chart-plot"
      role="slider"
      tabIndex={0}
      aria-label={title}
      aria-valuemin={0}
      aria-valuemax={last}
      aria-valuenow={chosen ?? now?.at ?? last}
      aria-valuetext={said && `${said.longName}: ${say(said.value)} ${what.toLowerCase()}`}
      onPointerMove={choose}
      onPointerDown={choose}
      // A finger leaves as soon as it lifts. Its value stays until the next tap elsewhere.
      onPointerLeave={({ pointerType }) => pointerType === 'mouse' && setChosen(undefined)}
      onFocus={({ currentTarget }) => {
        // A click chooses by itself. The keyboard starts from now.
        if (currentTarget.matches(':focus-visible')) setChosen((at) => at ?? now?.at ?? last)
      }}
      onBlur={() => setChosen(undefined)}
      onKeyDown={press}
    >
      {width > 0 && (
        <svg width={width} height={high} aria-hidden="true">
          {ticks.map((tick) => (
            <g key={tick} className="chart-tick">
              <line x1={room.left} x2={width - room.right} y1={up(tick)} y2={up(tick)} />
              <text x={room.left - 8} y={up(tick) + 4} textAnchor="end">
                {say(tick)}
              </text>
            </g>
          ))}
          {points.map(({ name }, at) =>
            at % every === 0 ? (
              <text key={name} x={across(at)} y={high - 5} textAnchor="middle">
                {name}
              </text>
            ) : null,
          )}
          {now && (
            <g className="chart-now">
              <line x1={across(now.at)} x2={across(now.at)} y1={room.top - 4} y2={high - room.bottom} />
              <text x={across(now.at)} y={12} textAnchor="middle">
                {now.name}
              </text>
            </g>
          )}
          <polyline points={points.map(({ value }, at) => `${across(at)},${up(value)}`).join(' ')} />
          {point && <circle cx={across(chosen!)} cy={up(point.value)} r={5} />}
        </svg>
      )}
      {point && (
        <div
          className="chart-tip"
          style={{ '--at': `${tipAt}px`, '--up': `${up(point.value)}px` } as CSSProperties}
        >
          {point.longName}: <strong>{say(point.value)}</strong>
        </div>
      )}
    </div>
  )
}
