import { NoAnswer, Refused } from '@ta-sdk/interop/client'

/** Why something did not happen, in words that are safe to show to a person. */
export interface Problem {
  /** Such as `Conflict`, or `NoAnswer`. `undefined` when the app itself is at fault. */
  readonly code: string | undefined
  readonly message: string
  /** What the person can do about it. */
  readonly next: string | undefined
  /** What is wrong with each field, by its name, such as `{ title: 'Use at least 2 characters.' }`. */
  readonly fields: Readonly<Record<string, string>>
}

type Words = Pick<Problem, 'message' | 'next'>

/** For these codes the API's own advice is written for the code that calls it. */
const forPeople: Readonly<Record<string, Words>> = {
  Conflict: {
    message: 'This changed since you opened it.',
    next: 'Nothing was overwritten. Look at the latest, then decide.',
  },
  InvalidInput: { message: 'Some of this does not fit.', next: 'Fix what is marked, then try again.' },
  NotFound: { message: 'This is not there, or you may not see it.', next: 'It may have been deleted.' },
  MissingReference: {
    message: 'This points to something that is not there, or that you may not see.',
    next: 'Choose another one, then try again.',
  },
  SumTooLarge: {
    message: 'These numbers add up to more than the app can say exactly.',
    next: 'Look at fewer of them at once.',
  },
}

/** What to say at the field, for codes whose `detail` only names fields. */
const atField: Readonly<Record<string, string>> = {
  NotUnique: 'This is already taken.',
  MissingReference: 'Choose another one.',
  UnderItself: 'Choose one that is not below this.',
}

/** A read has no field to mark, and what did not fit is no text for a person. */
const unfitRead: Words = { message: 'This cannot be looked up.', next: 'Take a filter away, then try again.' }

const characters = (count: string) => `${count} ${count === '1' ? 'character' : 'characters'}`

/** `"web" | "friend"` as `web, friend`. */
const listed = (choices: string) => choices.replaceAll('"', '').replaceAll(' | ', ', ')

/** How the app describes a rule, and what a person reads instead. */
const rules: ReadonlyArray<readonly [RegExp, (...found: ReadonlyArray<string>) => string]> = [
  [/^(Missing key|Expected string)$/, () => 'Fill this in.'],
  [/^Not accepted here$/, () => 'This cannot be set here.'],
  [/^Expected a string with at least (\d+)/, (_, min) => `Use at least ${characters(min!)}.`],
  [/^Expected a string with at most (\d+)/, (_, max) => `Use at most ${characters(max!)}.`],
  // The app says this of a text and of a list alike.
  [
    /^Expected a value with a length of at least (\d+)/,
    (_, min) => `This is too short. The least is ${min}.`,
  ],
  [
    /^Expected a value with a length of at most (\d+)/,
    (_, max) => `This is too long. The most is ${max}.`,
  ],
  [/^Expected a value greater than or equal to (.+)$/, (_, min) => `Use ${min} or more.`],
  [/^Expected a value less than or equal to (.+)$/, (_, max) => `Use ${max} or less.`],
  [/^Expected an integer$/, () => 'Enter a whole number.'],
  [/^Expected (a finite )?number$/, () => 'Enter a number.'],
  [/^Expected boolean$/, () => 'Choose yes or no.'],
  [/^Expected a (valid Date|real date|real day .*)$/, () => 'Enter a real date.'],
  [/^Expected a string matching the RegExp /, () => 'This does not have the right form.'],
  [/^Expected (".*")$/, (_, choices) => `Choose one of: ${listed(choices!)}.`],
  [/^Expected (an? .+|\d.+)$/, (_, wanted) => `Enter ${wanted}.`],
]

/** A rule nobody put in words for people is shown as the app says it. */
const ruleForPeople = (rule: string) => {
  for (const [pattern, words] of rules) {
    const found = pattern.exec(rule)
    if (found) return words(...found)
  }
  return rule
}

/** A line such as `title: Missing key`. A form knows `changes.title` and `input.title` as `title`. */
const fieldLine = /^(?:changes\.|input\.)?(\S+?): (.+)$/

const fieldsOf = ({ code = '', detail = '' }: Refused): Readonly<Record<string, string>> => {
  const taken = atField[code]
  if (taken !== undefined) {
    return Object.fromEntries(detail.split(', ').filter(Boolean).map((field) => [field, taken]))
  }
  // An error the app made itself may put anything in `detail`, so only this code is read as fields.
  if (code !== 'InvalidInput') return {}
  const fields: Record<string, string> = {}
  for (const line of detail.split('\n')) {
    const [, field, rule] = fieldLine.exec(line) ?? []
    if (field !== undefined && rule !== undefined) fields[field] ??= ruleForPeople(rule)
  }
  return fields
}

/** Whether something was changed or only read. Only a change can have gone through without an answer. */
type Tried = 'change' | 'read'

const afterFault: Readonly<Record<Tried, string>> = {
  change: 'It may have gone through. Look before you try it again.',
  read: 'If it keeps happening, tell whoever runs this app.',
}
const afterSilence: Readonly<Record<Tried, string>> = {
  change: 'Check your connection. If you changed something, look whether it went through.',
  read: 'Check your connection.',
}

const problemOfRefusal = (refusal: Refused, tried: Tried): Problem => {
  const { code, message, next, detail } = refusal
  const fields = fieldsOf(refusal)
  if (code === undefined) return { code, message, next: afterFault[tried], fields }
  if (code === 'InvalidInput' && tried === 'read') return { code, ...unfitRead, fields }
  // Without a `detail` the record is behind a private field, which this person cannot choose.
  const isTheirs = code !== 'MissingReference' || Boolean(detail)
  const words = isTheirs && Object.hasOwn(forPeople, code) ? forPeople[code]! : { message, next }
  // Without a field there is nothing to mark, so the person gets the reason itself.
  const isUnmarked = code === 'InvalidInput' && Object.keys(fields).length === 0
  return { code, ...words, ...(isUnmarked ? { next: detail } : {}), fields }
}

/** The problem to show, or `undefined` for an error that is no answer of the app. */
export const knownProblem = (error: unknown, tried: Tried): Problem | undefined => {
  if (error instanceof Refused) return problemOfRefusal(error, tried)
  if (error instanceof NoAnswer) {
    return { code: 'NoAnswer', message: error.message, next: afterSilence[tried], fields: {} }
  }
  return undefined
}

/**
 * Turns a refusal of the typed client into words for a person. Any other error is a
 * mistake in the page, so it is thrown again and never shown as a problem. Say `'read'` when the
 * call changes nothing, so that nobody is told that it may have gone through.
 *
 * @experimental
 */
export const problemFrom = (error: unknown, tried: Tried = 'change'): Problem => {
  const problem = knownProblem(error, tried)
  if (!problem) throw error
  return problem
}

/** Whether this person may not do it, or not any more. */
export const isDenied = ({ code }: Problem) => code === 'AccessDenied' || code === 'NotLoggedIn'

/** Whether the change may be there although no result came back. */
export const mayHaveRun = ({ code }: Problem) => code === undefined || code === 'NoAnswer'
