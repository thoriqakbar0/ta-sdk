import type { Field, ItemOf, ListOperation, Model, Problem } from '@ta-sdk/react'
import type { ReactNode } from 'react'
import { statesWithin } from './counts.ts'
import { type Question, useNumbers, type Where } from './numbers.ts'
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

/** The field to add up. Asking for one that cannot be added up is a mistake of the app. */
export const summedField = ({ name, aggregate, fields }: Model, { field }: Sum): Field => {
  if (!aggregate) throw new Error(`Expose \`aggregate\` on ${name} to add up its ${field}.`)
  const numbers = fields.filter(({ type }) => type === 'integer' || type === 'number')
  const found = numbers.find((one) => one.name === field)
  if (found) return found
  const known = numbers.map((one) => one.name).join(', ') || 'none'
  throw new Error(`${name} has no number called ${field} to add up. It has: ${known}.`)
}

/** Says how many records no sum has, such as `2 have no price`. */
export const sayEmpty = (empty: number, field: Pick<Field, 'name' | 'of'>) =>
  `${empty.toLocaleString('en-US')} ${empty === 1 ? 'has' : 'have'} no ${labelOf(field).toLowerCase()}`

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

/** What to ask for the sum of a field in each part of the records that match `where`. */
export const sumQuestion = (field: Field, where: Where, parts: ReadonlyArray<Where>): Question => {
  const filled = { ...where, [field.name]: { min: lowestOf(field) } }
  const inParts = parts.map((part): Question[number] => {
    const its = { ...where, ...part }
    return [{ kind: 'count', where: its }, { kind: 'sum', field: field.name, where: its }]
  })
  return [[{ kind: 'count', where }, { kind: 'count', where: filled }], ...inParts]
}

/**
 * What a field adds up to in each part of the records that match `where`, and how many each has.
 * Without a sum it asks nothing.
 */
export const useSums = (model: Model, sum: Sum | undefined, where: Where, parts: ReadonlyArray<Where>) => {
  const question = sum ? sumQuestion(summedField(model, sum), where, parts) : []
  const { numbers, problem } = useNumbers(model, question)
  if (!sum || !numbers) return { sums: undefined, problem }
  const [[all = 0, filled = 0] = [], ...inParts] = numbers
  const sums: Sums = {
    all,
    empty: all - filled,
    parts: inParts.map(([count = 0, sum = 0]) => ({ count, sum })),
  }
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
