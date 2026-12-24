import type { Field, ItemOf, ListOperation, Model, Operation, Problem } from '@ta-sdk/react'
import type { ReactNode } from 'react'
import { statesWithin } from './counts.ts'
import { useReading } from './reading.ts'
import { sayNumber } from './values.ts'
import { labelOf } from './words.ts'

/** A number field to add up, and how to say what it comes to. */
export interface Sum<Name extends string = string> {
  /** Such as `amount`. */
  readonly field: Name
  /** Draws the sum, such as with its currency. Without it, the sum is a bare number. */
  readonly draw?: (sum: number) => ReactNode
}

type NumberIn<Item> = {
  [Name in keyof Item & string]-?: Item[Name] extends number | null | undefined ? Name : never
}[keyof Item & string]

/** A `Sum` of the records of a list, so that a field that holds no number is a type error. */
export type SumOf<Op extends ListOperation> = Sum<Exclude<NumberIn<ItemOf<Op>>, 'revision'>>

export const drawSum = ({ draw = sayNumber }: Sum, sum: number): ReactNode => draw(sum)

/** The field to add up, or nothing when the API adds nothing up or has no such number to give. */
export const summedField = ({ aggregate, fields }: Model, sum: Sum | undefined) =>
  aggregate &&
  fields.find(({ name, type }) => name === sum?.field && (type === 'integer' || type === 'number'))

/** Says how many records no sum has, such as `2 have no price`. */
export const sayEmpty = (empty: number, field: Pick<Field, 'name' | 'of'>) =>
  `${empty.toLocaleString('en-US')} ${empty === 1 ? 'has' : 'have'} no ${labelOf(field).toLowerCase()}`

type Where = Readonly<Record<string, unknown>>
type Aggregate = Operation<
  { where: Where; aggregates: Record<string, object> },
  Readonly<Record<string, number | string | null>>
>

interface Asked {
  readonly field: Pick<Field, 'name' | 'type'>
  readonly where: Where
  readonly parts: ReadonlyArray<Where>
}

/** The client also has text and `null` for an answer, as for the last date. A sum is a number. */
const numberIn = (value: number | string | null | undefined): number => {
  if (typeof value !== 'number') throw new Error(`A sum came back as ${value}.`)
  return value
}

/** Some of the records: how many there are, and what a field of theirs adds up to. */
export interface PartSum {
  readonly count: number
  readonly sum: number
}

interface Sums {
  /** How many records match in all. */
  readonly all: number
  /** How many of those hold no number, so that no sum has them. */
  readonly empty: number
  readonly parts: ReadonlyArray<PartSum>
}

/**
 * The records that hold any number are those with at least this one. The outline cannot tell which
 * fields may be empty: it does not say `.optional()`, and asking for `null` elsewhere is refused.
 */
const lowestOf = ({ type }: Pick<Field, 'type'>) =>
  type === 'integer' ? Number.MIN_SAFE_INTEGER : -Number.MAX_VALUE

/** Everything in one call. From two, a count and the sum beside it could cover different records. */
export const readSums =
  (aggregate: Aggregate) =>
  async ({ field, where, parts }: Asked): Promise<ReadonlyArray<Sums>> => {
    const inParts = parts.flatMap((part, at) => [
      [`count ${at}`, { kind: 'count', where: part }],
      [`sum ${at}`, { kind: 'sum', field: field.name, where: part }],
    ])
    const filled = { kind: 'count', where: { [field.name]: { min: lowestOf(field) } } }
    const aggregates = { all: { kind: 'count' }, filled, ...Object.fromEntries(inParts) }
    const found = await aggregate({ where, aggregates })
    const all = numberIn(found['all'])
    const sums = {
      all,
      empty: all - numberIn(found['filled']),
      parts: parts.map((_, at) => ({
        count: numberIn(found[`count ${at}`]),
        sum: numberIn(found[`sum ${at}`]),
      })),
    }
    return [sums]
  }

/**
 * What a field adds up to in each part of the records that match `where`, and how many each has.
 * The database adds them up. There can be 19 parts: a call takes 40 aggregates, each part needs
 * two, and two more count all the records and those with a number.
 */
export const useSums = (model: Model, sum: Sum | undefined, where: Where, parts: ReadonlyArray<Where>) => {
  const { name = '', type = '' } = summedField(model, sum) ?? {}
  const aggregate = name ? model.aggregate : undefined
  const { items, problem } = useReading(aggregate, readSums, { field: { name, type }, where, parts })
  // A list keeps what it had when it cannot be read again. An old sum would look like the new one.
  const [sums] = (problem ? [] : (items ?? [])) as ReadonlyArray<Sums>
  return { sums, problem }
}

export interface StateSums {
  readonly sums: Sums | undefined
  /** `undefined` too for a state the filters leave out. */
  readonly in: (state: string | null) => PartSum | undefined
  readonly problem: Problem | undefined
}

/** What a field adds up to in each state, and how many records stand there. */
export const useStateSums = (model: Model, sum: Sum | undefined, filters: Where): StateSums => {
  const { state } = model
  const states = state ? statesWithin(state, filters) : []
  const inState = states.map((value) => ({ [state!.name]: value }))
  const { sums, problem } = useSums(model, sum, filters, inState)
  return { sums, in: (value) => sums?.parts[states.indexOf(value)], problem }
}
