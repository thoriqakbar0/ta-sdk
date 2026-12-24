import { Refused } from '@ta-sdk/interop/client'
import { type ListOperation, type Model, type Operation, useList } from '@ta-sdk/react'

export type Where = Readonly<Record<string, unknown>>

/** One number to ask the database for: how many records match, or what a field of them adds up to. */
export type Asked =
  | { readonly kind: 'count'; readonly where: Where }
  | { readonly kind: 'sum'; readonly field: string; readonly where: Where }

/** Numbers that belong beside each other, such as how many deals and their worth. */
type Group = ReadonlyArray<Asked>
/** All that one part of the page asks. */
export type Question = ReadonlyArray<Group>

type Results = Readonly<Record<string, number | string | null>>
type Aggregate = Operation<{ where: Where; aggregates: Record<string, Asked> }, Results>

/** What one call takes. The API refuses more. */
const most = { aggregates: 40, conditions: 100, values: 90 }

/** What a condition such as `{ min, max }` counts for. An empty field has no value to send. */
const sizeOf = (given: unknown) => {
  const isTests = typeof given === 'object' && given !== null
  const tests = isTests ? Object.values(given).flat() : [given]
  return { conditions: tests.length, values: tests.filter((value) => value !== null).length }
}

/** The conditions that all of them have, so that the call says each of these once. */
const sharedIn = (asked: Group): Where => {
  const [first, ...others] = asked
  const isShared = ([name, given]: [string, unknown]) =>
    others.every(({ where }) => name in where && JSON.stringify(where[name]) === JSON.stringify(given))
  return Object.fromEntries(Object.entries(first?.where ?? {}).filter(isShared))
}

/** The input of one call, and the name each number has in it. The same number is asked once. */
const callFor = (question: Question) => {
  const byText = new Map(question.flat().map((one) => [JSON.stringify(one), one]))
  const where = sharedIn([...byText.values()])
  const names = new Map([...byText.keys()].map((text, at) => [text, `number ${at}`]))
  const aggregates: Record<string, Asked> = {}
  for (const [text, one] of byText) {
    const own = Object.entries(one.where).filter(([name]) => !(name in where))
    aggregates[names.get(text)!] = { ...one, where: Object.fromEntries(own) }
  }
  return { input: { where, aggregates }, nameOf: (one: Asked) => names.get(JSON.stringify(one))! }
}

const fits = (question: Question): boolean => {
  const { where, aggregates } = callFor(question).input
  const asked = Object.values(aggregates)
  const wheres = [where, ...asked.map((one) => one.where)]
  const sizes = wheres.flatMap(Object.values).map(sizeOf)
  const total = (of: 'conditions' | 'values') => sizes.reduce((sum, size) => sum + size[of], 0)
  return (
    asked.length <= most.aggregates &&
    total('conditions') <= most.conditions &&
    total('values') <= most.values
  )
}

/**
 * Puts questions in as few calls as they fit in. One question stays in one call if it can. If it is too
 * large for that, only its groups stay whole.
 */
export const packed = (questions: ReadonlyArray<Question>): ReadonlyArray<ReadonlyArray<Question>> => {
  const calls: Array<Array<Question>> = []
  const parts = questions.flatMap((one) => (fits(one) ? [one] : one.map((group) => [group])))
  for (const part of parts) {
    const call = calls.find((call) => fits([...call, part].flat()))
    if (call) call.push(part)
    else calls.push([part])
  }
  return calls
}

/** The client also has text and `null` for an answer, as for the last date. These are all numbers. */
const numberIn = (value: number | string | null | undefined): number => {
  if (typeof value !== 'number') throw new Error(`A number came back as ${value}.`)
  return value
}

/** Runs one call, and finds the numbers of a group in what came back. */
const read = async (aggregate: Aggregate, parts: ReadonlyArray<Question>) => {
  const { input, nameOf } = callFor(parts.flat())
  const found = await aggregate(input)
  return (group: Group) => group.map((one) => numberIn(found[nameOf(one)]))
}

/** One sum that is too large takes its whole call with it. The other parts can still be read. */
const isTooLarge = (error: unknown) => error instanceof Refused && error.code === 'SumTooLarge'

/** The numbers of each group in these parts, from one call. */
const send = (aggregate: Aggregate, parts: ReadonlyArray<Question>) => {
  const together = read(aggregate, parts)
  return parts.flatMap((part) => {
    const its = together.catch((error) => {
      if (parts.length === 1 || !isTooLarge(error)) throw error
      return read(aggregate, [part])
    })
    return part.map((group) => [group, its.then((numbersOf) => numbersOf(group))] as const)
  })
}

type Numbers = ReadonlyArray<ReadonlyArray<number>>

/** Asks all that comes in one moment together, such as every chart of a page. */
export const askingTogether = (aggregate: Aggregate) => {
  let waiting: Array<{ question: Question; answer: (numbers: Promise<Numbers>) => void }> = []
  const sendAll = () => {
    const asked = waiting
    waiting = []
    const calls = packed(asked.map(({ question }) => question))
    const answers = new Map(calls.flatMap((parts) => send(aggregate, parts)))
    for (const { question, answer } of asked) {
      answer(Promise.all(question.map((group) => answers.get(group)!)))
    }
  }
  return (question: Question) =>
    new Promise<Numbers>((answer) => {
      if (waiting.length === 0) queueMicrotask(sendAll)
      waiting.push({ question, answer })
    })
}

const nothing: ListOperation = Object.assign(async () => ({ items: [], nextCursor: null }), {
  operation: 'Nothing',
})

/** One for each model, so that everything on the screen that asks the same shares the answer. */
const lists = new WeakMap<Operation, ListOperation>()

/** The numbers as a list of one page. So they are read again after every change, as lists are. */
const asList = (aggregate: Operation): ListOperation => {
  const known = lists.get(aggregate)
  if (known) return known
  const ask = askingTogether(aggregate)
  const page = async ({ question }: { question: Question }) => ({
    items: await ask(question),
    nextCursor: null,
  })
  const list: ListOperation = Object.assign(page, { operation: aggregate.operation })
  lists.set(aggregate, list)
  return list
}

/**
 * Asks the database for the numbers of one part of a page, with `AggregateDeal` or the like. An
 * app that does not offer it has pages without numbers.
 */
export const useNumbers = ({ aggregate }: Model, question: Question) => {
  const isAsked = aggregate !== undefined && question.length > 0
  const { items, problem } = useList(isAsked ? asList(aggregate) : nothing, { question })
  // A list keeps what it had when it cannot be read again. An old number would look like the new one.
  const numbers = isAsked && !problem ? (items as Numbers | undefined) : undefined
  return { numbers, problem }
}
