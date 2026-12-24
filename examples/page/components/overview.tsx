import type { Field, ListOperation, Model } from '@ta-sdk/react'
import { Fragment, type ReactNode } from 'react'
import { linkTo } from '../lib/address.ts'
import { stateBars, weeksAround } from '../lib/chart.ts'
import { useCounts, useStateCounts } from '../lib/counts.ts'
import { addDays, isDated, rangeOf, sayDate, today } from '../lib/days.ts'
import { type FiltersOf, readFilters } from '../lib/list-query.ts'
import { treesIn, useModelOf, useMyModels } from '../lib/models.ts'
import { pageName, pageOf, useHasPage, usePageModels } from '../lib/pages.ts'
import { useTold } from '../lib/problems.ts'
import { drawSum, sayEmpty, type Sum, type SumOf, summedField, useStateSums, useSums } from '../lib/sums.ts'
import { labelOf, manyOf } from '../lib/words.ts'
import { BarChart, LineChart, NumberChart } from './chart.tsx'
import { Page } from './page.tsx'
import { Together } from './together.tsx'
import './overview.css'

interface OverviewProps {
  /** Your own charts, in the place of the usual ones. */
  children?: ReactNode
  /**
   * What to add up, by the name of its model, such as `{ Deal: { field: 'amount' } }`. It gets a
   * chart by state. A model without a state gets one number: won and lost deals together would
   * mean nothing.
   */
  sums?: Readonly<Record<string, Sum>>
}

const noSums = {}

/** The first page: how many there are of everything, and a chart for each state and each date. */
export function Overview({ children, sums = noSums }: OverviewProps) {
  const { pages } = usePageModels()
  const sumOf = ({ name }: Model) => (Object.hasOwn(sums, name) ? sums[name] : undefined)
  return (
    <Page title="Overview" note={sayDate(today(), { weekday: 'long', month: 'long', day: 'numeric' })}>
      <div className="overview">
        <Together>
          <div className="overview-numbers">
            {pages.map((model) => {
              const sum = sumOf(model)
              return (
                <Fragment key={model.name}>
                  {model.aggregate && <Total of={model.list} />}
                  {sum && !model.state && <Total of={model.list} sum={sum} />}
                </Fragment>
              )
            })}
          </div>
          <div className="overview-charts">
            {children ??
              pages.map((model) => <Charts key={model.name} model={model} sum={sumOf(model)} />)}
          </div>
        </Together>
      </div>
    </Page>
  )
}

/** The usual charts of one model. */
function Charts({ model, sum }: { model: Model; sum: Sum | undefined }) {
  const dates = model.aggregate ? model.fields.filter(isDated) : []
  return (
    <>
      {model.aggregate && <ByState of={model.list} />}
      {sum && <ByState of={model.list} sum={sum} />}
      {dates.map(({ name }) => (
        <ByWeek key={name} of={model.list} by={name} />
      ))}
    </>
  )
}

const createdAt = { type: 'datetime' }
const newDays = 30

/** Some of the records, such as those of one branch. */
export interface Part<Filters = Readonly<Record<string, string>>> {
  /**
   * What narrows them, as in the address of their list: a state, a link, a choice, or yes or no. A
   * filter that the model does not have is an error.
   */
  readonly query: Filters
  /** How a chart says it, such as `in Nordics`. */
  readonly name: string
}
const everything: Part = { query: {}, name: '' }
/** Past the types of one model, a filter is a name and a text, as in an address. */
const partOf = (only: Part<object> | undefined) => (only as Part | undefined) ?? everything

const useFilters = (model: Model, { query }: Part) => {
  const trees = treesIn(useMyModels())
  return readFilters(model, query, trees)
}

interface TotalProps<Op extends ListOperation> extends ChartOf<Op> {
  /** Adds up a number of the records, such as what deals are worth. Without it, they are counted. */
  sum?: SumOf<Op> | undefined
}

/** One number for all the records: how many there are, or what a field of them adds up to. */
export function Total<Op extends ListOperation>({ of, only, sum }: TotalProps<Op>) {
  const model = useCounted(of)
  if (!model) return null
  if (!sum) return <CountTotal model={model} only={partOf(only)} />
  return <SumTotal model={model} only={partOf(only)} field={summedField(model, sum)} sum={sum} />
}

function SumTotal({ model, only, field, sum }: Summed & { only: Part }) {
  const { sums, problem } = useSums(model, sum, useFilters(model, only), [{}])
  useTold(problem)
  const name = sumName(model, field)
  if (!sums) return problem ? <NotSummed name={name} /> : <div className="overview-waiting" />
  return (
    <NumberChart
      title={name}
      value={sums.parts[0]!.sum}
      draw={(value) => drawSum(sum, value)}
      note={saySummed(sums, model, field, only)}
      link={linkTo({ page: pageOf(model), query: only.query })}
    />
  )
}

/** How many records there are, and how many of them are new. */
function CountTotal({ model, only }: { model: Model; only: Part }) {
  const now = today()
  const recently = { createdAt: rangeOf(createdAt, addDays(now, 1 - newDays), now) }
  const filters = useFilters(model, only)
  const { counts, problem } = useCounts(model, [filters, { ...filters, ...recently }])
  useTold(problem)
  if (!counts) return problem ? <NotRead /> : <div className="overview-waiting" />
  const [all = 0, added = 0] = counts
  const note = added === 0 ? 'None' : added.toLocaleString('en-US')
  return (
    <NumberChart
      title={pageName(model)}
      value={all}
      note={`${note} added in ${newDays} days`}
      link={linkTo({ page: pageOf(model), query: only.query })}
    />
  )
}

/** Keeps the place of a number or a chart. The page says once why. */
const NotRead = () => <p className="chart overview-waiting quiet">Not read</p>

/** The API refused to add up, or could not. A 0 here would be read as an answer. */
const NotSummed = ({ name }: { name: string }) => (
  <p className="chart overview-waiting quiet">{name}: not added up</p>
)

interface Summed {
  model: Model
  field: Field
  sum: Sum
}

const sumName = (model: Model, field: Field) => `${labelOf(field)} of ${manyOf(model)}`

interface ChartOf<Op extends ListOperation = ListOperation> {
  /** The list of the model, such as `crm.ListDeal`. */
  of: Op
  /** Without it, it covers them all. */
  only?: Part<FiltersOf<Op>>
}

/** The model of a list, or nothing when this person may not see it. */
const useCounted = (of: ListOperation) => {
  const model = useModelOf(of)
  if (model && !model.aggregate) throw new Error(`Expose \`aggregate\` on ${model.name} to count its records.`)
  return model
}

interface ByStateProps<Op extends ListOperation> extends ChartOf<Op> {
  /** Adds up a number of the records in each state. Without it, they are counted. */
  sum?: SumOf<Op> | undefined
}

/** How many records stand in each state, or what a field of them adds up to. */
export function ByState<Op extends ListOperation>({ of, only, sum }: ByStateProps<Op>) {
  const model = useCounted(of)
  if (!model?.state) return null
  if (!sum) return <StateChart model={model} state={model.state} only={partOf(only)} />
  const field = summedField(model, sum)
  return <SumChart model={model} state={model.state} only={partOf(only)} field={field} sum={sum} />
}

interface StateChartProps {
  model: Model
  state: Field
  only: Part
}

function StateChart({ model, state, only }: StateChartProps) {
  const counts = useStateCounts(model, useFilters(model, only))
  const hasPage = useHasPage(model)
  useTold(counts.problem)
  if (counts.all === undefined) return counts.problem ? <NotRead /> : <Waiting />
  return (
    <BarChart
      title={`${pageName(model)} by ${labelOf(state).toLowerCase()}`}
      covers={sayAll(counts.all, model, only)}
      bars={stateBars(model, state, counts.in, hasPage, only.query)}
    />
  )
}

function SumChart({ model, state, only, field, sum }: StateChartProps & Summed) {
  const { sums, in: inState, problem } = useStateSums(model, sum, useFilters(model, only))
  const hasPage = useHasPage(model)
  useTold(problem)
  const name = `${sumName(model, field)} by ${labelOf(state).toLowerCase()}`
  if (!sums) return problem ? <NotSummed name={name} /> : <Waiting />
  return (
    <BarChart
      title={name}
      covers={saySummed(sums, model, field, only)}
      draw={(value) => drawSum(sum, value)}
      bars={stateBars(model, state, (value) => inState(value)?.sum, hasPage, only.query)}
    />
  )
}

const Waiting = () => <div className="chart overview-waiting" />
const sayAll = (all: number, model: Model, { name }: Part) => {
  const word = all === 1 ? 'The only one' : `All ${all.toLocaleString('en-US')} ${manyOf(model)}`
  return [all === 0 ? `There are no ${manyOf(model)} yet` : word, name].join(' ').trim()
}

/** Records without a number are in no sum, so it may not say that it covers them. */
export const saySummed = (
  { all, empty }: { readonly all: number; readonly empty: number },
  model: Model,
  field: Field,
  only: Part = everything,
) => {
  if (empty === 0) return sayAll(all, model, only) + (all > 1 ? ', added up' : '')
  const summed = (all - empty).toLocaleString('en-US')
  const some = `${summed} of ${all.toLocaleString('en-US')} ${manyOf(model)} ${only.name}`.trim()
  return `${some}, added up. ${sayEmpty(empty, field)}`
}

const weeksBefore = 4
const weeksAfter = 7

interface ByWeekProps<Op extends ListOperation> extends ChartOf<Op> {
  /** The name of the date. Without it, the first one of the model. */
  by?: string
}

/** How many records fall in each week around now, by a date of theirs. */
export function ByWeek<Op extends ListOperation>({ of, by, only }: ByWeekProps<Op>) {
  const model = useCounted(of)
  const dates = model?.fields.filter(isDated) ?? []
  const field = by === undefined ? dates[0] : dates.find(({ name }) => name === by)
  if (model && by !== undefined && !field) {
    const known = dates.map(({ name }) => name).join(', ') || 'none'
    throw new Error(`${model.name} has no date called ${by}. It has: ${known}.`)
  }
  return model && field && <WeekChart model={model} field={field} only={partOf(only)} />
}

function WeekChart({ model, field, only }: { model: Model; field: Field; only: Part }) {
  const filters = useFilters(model, only)
  const weeks = weeksAround(weeksBefore, weeksAfter)
  const inWeek = weeks.map(({ first, last }) => ({
    ...filters,
    [field.name]: rangeOf(field, first, last),
  }))
  const { counts, problem } = useCounts(model, [filters, ...inWeek])
  useTold(problem)
  if (!counts) return problem ? <NotRead /> : <Waiting />
  const [all = 0, ...values] = counts
  const shown = values.reduce((sum, value) => sum + value, 0)
  const say = (day: string) => sayDate(day, { month: 'short', day: 'numeric' })
  const rest = field.nullable ? 'earlier, later or have no date' : 'earlier or later'
  const inWeeks = `${shown.toLocaleString('en-US')} of ${all.toLocaleString('en-US')}`
  const some = `${inWeeks} ${manyOf(model)} ${only.name}`.trim()

  return (
    <LineChart
      title={`${pageName(model)} by week: ${labelOf(field).toLowerCase()}`}
      covers={shown === all ? sayAll(all, model, only) : `${some}. The others are ${rest}`}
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
