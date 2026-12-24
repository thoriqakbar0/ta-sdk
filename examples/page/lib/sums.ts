import type { ItemOf, ListOperation, Model, Operation, Problem } from '@ta-sdk/react'
import type { ReactNode } from 'react'
import { statesOf } from './counts.ts'
import { useReading } from './reading.ts'
import { sayNumber } from './values.ts'

/** A number field to add up, and how to say what it comes to. */
export interface Sum<Name extends string = string> {
  /** Such as `amount`. */
  readonly field: Name
  /** Draws the sum, such as with its currency. Without it, the sum is a bare number. */
  readonly draw?: (sum: number) => ReactNode
}

type NumberIn<Item> = {
  [Name in keyof Item & string]-?: Item[Name] extends number | null ? Name : never
}[keyof Item & string]

/** A `Sum` of the records of a list, so that a field that holds no number is a type error. */
export type SumOf<Op extends ListOperation> = Sum<Exclude<NumberIn<ItemOf<Op>>, 'revision'>>

export const drawSum = ({ draw = sayNumber }: Sum, sum: number): ReactNode => draw(sum)

/** The field to add up, or nothing when the API adds nothing up or has no such number to give. */
export const summedField = ({ aggregate, fields }: Model, sum: Sum | undefined) =>
  aggregate &&
  fields.find(({ name, type }) => name === sum?.field && (type === 'integer' || type === 'number'))

type Where = Readonly<Record<string, unknown>>
type Aggregate = Operation<
  { where: Where; aggregates: Record<string, object> },
  Readonly<Record<string, number | string | null>>
>

interface Asked {
  readonly field: string
  readonly where: Where
  readonly parts: ReadonlyArray<Where>
}

/** The client also has text and `null` for an answer, as for the last date. A sum is a number. */
const numberIn = (value: number | string | null | undefined): number => {
  if (typeof value !== 'number') throw new Error(`A sum came back as ${value}.`)
  return value
}

/** Everything in one call, so the numbers of a chart belong together. */
export const readSums =
  (aggregate: Aggregate) =>
  async ({ field, where, parts }: Asked) => {
    const sums = parts.map((part, at) => [`part ${at}`, { kind: 'sum', field, where: part }])
    const aggregates = { count: { kind: 'count' }, ...Object.fromEntries(sums) }
    const found = await aggregate({ where, aggregates })
    return [found['count'], ...parts.map((_, at) => found[`part ${at}`])].map(numberIn)
  }

/**
 * What a field adds up to in each part of the records that match `where`, and how many match.
 * The database adds them up. There can be 39 parts, because that is what one call takes.
 */
export const useSums = (model: Model, sum: Sum | undefined, where: Where, parts: ReadonlyArray<Where>) => {
  const field = summedField(model, sum)?.name ?? ''
  const aggregate = field ? model.aggregate : undefined
  const { items, problem } = useReading(aggregate, readSums, { field, where, parts })
  // A list keeps what it had when it cannot be read again. An old sum would look like the new one.
  const [count, ...sums] = (problem ? [] : (items ?? [])) as ReadonlyArray<number>
  return { count, sums, problem }
}

export interface StateSums {
  /** How many records were added up in all. */
  readonly count: number | undefined
  readonly in: (state: string | null) => number | undefined
  readonly problem: Problem | undefined
}

/** What a field adds up to in each state. */
export const useStateSums = (model: Model, sum: Sum | undefined, filters: Where): StateSums => {
  const { state } = model
  const states = state ? statesOf(state) : []
  const inState = states.map((value) => ({ [state!.name]: value }))
  const { count, sums, problem } = useSums(model, sum, filters, inState)
  return { count, in: (value) => sums[states.indexOf(value)], problem }
}
