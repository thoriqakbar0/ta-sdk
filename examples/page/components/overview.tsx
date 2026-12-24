import type { ListOperation, Model } from '@ta-sdk/react'
import type { ReactNode } from 'react'
import { linkTo } from '../lib/address.ts'
import { stateBars, weeksAround } from '../lib/chart.ts'
import { useCounts, useStateCounts } from '../lib/counts.ts'
import { addDays, isDated, rangeOf, sayDate, today } from '../lib/days.ts'
import { useModelOf } from '../lib/models.ts'
import { pageName, pageOf, useHasPage, usePageModels } from '../lib/pages.ts'
import { useTold } from '../lib/problems.ts'
import { labelOf, manyOf } from '../lib/words.ts'
import { BarChart, LineChart, NumberChart } from './chart.tsx'
import { Page } from './page.tsx'
import { Together } from './together.tsx'
import './overview.css'

interface OverviewProps {
  /** Your own charts, in the place of the usual ones. */
  children?: ReactNode
}

/** The first page: how many there are of everything, and a chart for each state and each date. */
export function Overview({ children }: OverviewProps) {
  const { pages } = usePageModels()
  const counted = pages.filter(({ count }) => count)
  return (
    <Page title="Overview" note={sayDate(today(), { weekday: 'long', month: 'long', day: 'numeric' })}>
      <div className="overview">
        <Together>
          <div className="overview-numbers">
            {counted.map((model) => (
              <Total key={model.name} model={model} />
            ))}
          </div>
          <div className="overview-charts">
            {children ??
              counted.map((model) => [
                model.state && <ByState key={`${model.name} state`} of={model.list} />,
                ...model.fields
                  .filter(isDated)
                  .map(({ name }) => <ByWeek key={`${model.name} ${name}`} of={model.list} by={name} />),
              ])}
          </div>
        </Together>
      </div>
    </Page>
  )
}

const createdAt = { type: 'datetime' }
const newDays = 30

function Total({ model }: { model: Model }) {
  const now = today()
  const recently = { createdAt: rangeOf(createdAt, addDays(now, 1 - newDays), now) }
  const { counts, problem } = useCounts(model, [{}, recently])
  useTold(problem)
  if (!counts) return problem ? <NotRead /> : <div className="overview-waiting" />
  const [all = 0, added = 0] = counts
  const note = added === 0 ? 'None' : added.toLocaleString('en-US')
  return (
    <NumberChart
      title={pageName(model)}
      value={all}
      note={`${note} added in ${newDays} days`}
      link={linkTo({ page: pageOf(model) })}
    />
  )
}

/** Keeps the place of a number or a chart. The page says once why. */
const NotRead = () => <p className="chart overview-waiting quiet">Not read</p>

interface ChartOf {
  /** The list of the model it counts, such as `crm.ListDeal`. */
  of: ListOperation
}

/** How many records stand in each state. */
export function ByState({ of }: ChartOf) {
  const model = useModelOf(of)
  return model?.state && <StateChart model={model} state={model.state} />
}

function StateChart({ model, state }: { model: Model; state: NonNullable<Model['state']> }) {
  const counts = useStateCounts(model)
  const hasPage = useHasPage(model)
  useTold(counts.problem)
  if (counts.all === undefined) return counts.problem ? <NotRead /> : <Waiting />
  return (
    <BarChart
      title={`${pageName(model)} by ${labelOf(state).toLowerCase()}`}
      covers={sayAll(counts.all, model)}
      bars={stateBars(model, state, counts.in, hasPage)}
    />
  )
}

const Waiting = () => <div className="chart overview-waiting" />
const sayAll = (all: number, model: Model) => {
  const word = all === 1 ? 'The only one' : `All ${all.toLocaleString('en-US')} ${manyOf(model)}`
  return all === 0 ? `There are no ${manyOf(model)} yet` : word
}

const weeksBefore = 4
const weeksAfter = 7

interface ByWeekProps extends ChartOf {
  /** The name of the date. Without it, the first one of the model. */
  by?: string
}

/** How many records fall in each week around now, by a date of theirs. */
export function ByWeek({ of, by }: ByWeekProps) {
  const model = useModelOf(of)
  const dates = model?.fields.filter(isDated) ?? []
  const field = by === undefined ? dates[0] : dates.find(({ name }) => name === by)
  return model && field && <WeekChart model={model} field={field} />
}

function WeekChart({ model, field }: { model: Model; field: Model['fields'][number] }) {
  const weeks = weeksAround(weeksBefore, weeksAfter)
  const inWeek = weeks.map(({ first, last }) => ({ [field.name]: rangeOf(field, first, last) }))
  const { counts, problem } = useCounts(model, [{}, ...inWeek])
  useTold(problem)
  if (!counts) return problem ? <NotRead /> : <Waiting />
  const [all = 0, ...values] = counts
  const shown = values.reduce((sum, value) => sum + value, 0)
  const say = (day: string) => sayDate(day, { month: 'short', day: 'numeric' })
  const rest = field.nullable ? 'earlier, later or have no date' : 'earlier or later'
  const some = `${shown.toLocaleString('en-US')} of ${all.toLocaleString('en-US')} ${manyOf(model)}`

  return (
    <LineChart
      title={`${pageName(model)} by week: ${labelOf(field).toLowerCase()}`}
      covers={shown === all ? sayAll(all, model) : `${some}. The others are ${rest}`}
      each="Week"
      what={pageName(model)}
      now={{ at: weeksBefore, name: 'This week' }}
      points={weeks.map(({ first, last }, at) => ({
        name: say(first),
        longName: `${say(first)} to ${say(last)}`,
        value: values[at] ?? 0,
      }))}
    />
  )
}
