import { AccessDenied, NotFound, publicMessageOf } from '@ta-sdk/core'
import * as Schema from 'effect/Schema'
import { type ActionChanges, type ErrorClass, ownErrors, strict, tagOf } from './action.ts'
import { InvalidInput, StillReferenced } from './errors.ts'
import { type AnyField, type Fields, isNumeric, startOf } from './fields.ts'
import type { AnyModel } from './model.ts'
import { maxPage } from './page.ts'

/** What values a field takes. `min` and `max` count characters, or bound the value of a number. */
interface FieldRules {
  readonly type: AnyField['settings']['type']
  readonly nullable: boolean
  /** What a `oneOf` field allows. */
  readonly choices?: ReadonlyArray<string>
  /** The model an `id` belongs to. */
  readonly of?: string
  readonly min?: number
  readonly max?: number
}

export interface InspectedField extends FieldRules {
  /** `editable`: callers set and read it. `readonly`: they read it. `private`: neither. */
  readonly access: 'editable' | 'readonly' | 'private'
  readonly unique: boolean
  readonly optional: boolean
  /** The value a new record gets when none is given. A datetime is ISO text. */
  readonly default?: unknown
}

export interface InspectedInput extends FieldRules {
  readonly required: boolean
}

export interface InspectedFailure {
  readonly code: string
  /** The message callers may see. Missing when the error declares none. */
  readonly message?: string
  /** When it can happen, if that depends on more than this model. */
  readonly onlyIf?: string
}

export interface InspectedOperation {
  /** The grant a caller needs. */
  readonly grant: string
  /** Runs on the record as the caller read it, and fails with `Conflict` if it changed since. */
  readonly onRecord: boolean
  /** What the caller passes, by name. Missing when an Effect Schema describes it. */
  readonly input?: Readonly<Record<string, InspectedInput>>
  /**
   * The JSON form of an input the author wrote as an Effect Schema. In code,
   * pass what that schema takes, such as a `Date` where this says text.
   */
  readonly inputAsJson?: object
  /** The fields that `where` and `orderBy` take before this read. */
  readonly filters?: ReadonlyArray<string>
  /** Where the new values come from. Missing when the operation sets none. */
  readonly changes?: ActionChanges
  readonly failures: ReadonlyArray<InspectedFailure>
}

export interface Inspection {
  readonly model: string
  readonly fields: Readonly<Record<string, InspectedField>>
  readonly operations: Readonly<Record<string, InspectedOperation>>
}

const rulesOf = ({ settings: { type, nullable, choices, target, min, max } }: AnyField): FieldRules => ({
  type,
  nullable,
  ...(choices === undefined ? {} : { choices: [...choices] }),
  ...(target === undefined ? {} : { of: target.name }),
  ...(min === undefined ? {} : { min }),
  ...(max === undefined ? {} : { max }),
})

const mapFields = <T>(fields: Fields, each: (field: AnyField) => T) =>
  Object.fromEntries(Object.entries(fields).map(([key, field]) => [key, each(field)]))

/** Dates become text, so the result is the same data after a trip through JSON. */
const plainValue = (value: unknown) => (value instanceof Date ? value.toISOString() : value)

const plainChanges = (changes: ActionChanges): ActionChanges => {
  if (!('to' in changes)) return changes
  const values = Object.entries(changes.to).map(([key, value]) => [key, plainValue(value)])
  return { to: Object.fromEntries(values) }
}

const inspectField = (field: AnyField): InspectedField => {
  const { access, unique, optional } = field.settings
  const value = startOf(field)
  const start = value === undefined ? {} : { default: plainValue(value) }
  return { ...rulesOf(field), access, unique, optional, ...start }
}

const inputs = (fields: Fields, required: (field: AnyField) => boolean) =>
  mapFields(fields, (field): InspectedInput => ({ ...rulesOf(field), required: required(field) }))

export const jsonForm = (takes: Schema.Top) => {
  const { schema, definitions } = Schema.toJsonSchemaDocument(takes, strict)
  return Object.keys(definitions).length === 0 ? schema : { ...schema, $defs: definitions }
}

const actionInput = (takes: Fields | Schema.Top) =>
  Schema.isSchema(takes)
    ? { inputAsJson: jsonForm(takes) }
    : { input: inputs(takes, ({ settings }) => !settings.optional) }

export const inspectFailure = (error: ErrorClass): InspectedFailure => {
  const message = publicMessageOf(error)
  const onlyIf = error === StillReferenced ? { onlyIf: 'another model points here' } : {}
  return { code: tagOf(error), ...(message === undefined ? {} : { message }), ...onlyIf }
}

const limitsText = ({ type, min, max }: FieldRules) => {
  const count = (limit: number) => {
    if (isNumeric(type)) return `${limit}`
    return limit === 1 ? '1 character' : `${limit} characters`
  }
  if (min !== undefined && max !== undefined) return `${type} of ${min} to ${count(max)}`
  if (min !== undefined) return `${type} of at least ${count(min)}`
  if (max !== undefined) return `${type} of at most ${count(max)}`
  return type
}

const allowedText = (rules: FieldRules) => {
  if (rules.of) return `${rules.of} ID`
  if (rules.choices) return `one of ${rules.choices.map((choice) => JSON.stringify(choice)).join(', ')}`
  return limitsText(rules)
}

const rulesText = (rules: FieldRules) =>
  rules.nullable ? `${allowedText(rules)} or null` : allowedText(rules)

const accessText = {
  editable: 'callers read and set it',
  readonly: 'callers read it',
  private: 'private to the server',
}

const fieldText = (field: InspectedField) =>
  [
    rulesText(field),
    field.unique ? 'unique' : '',
    field.optional ? 'optional' : '',
    'default' in field ? `starts as ${JSON.stringify(field.default)}` : '',
    accessText[field.access],
  ]
    .filter(Boolean)
    .join(', ')

const inputText = ({ onRecord, input, inputAsJson, filters }: InspectedOperation) => {
  const parts = [
    ...(filters ? [`where and orderBy on ${filters.join(', ')}`] : []),
    ...(onRecord ? ['the record you read'] : []),
    ...Object.entries(input ?? {}).map(
      ([key, field]) => `${key} (${rulesText(field)}${field.required ? '' : ', optional'})`,
    ),
    ...(inputAsJson ? [`an Effect Schema, which as JSON is ${JSON.stringify(inputAsJson)}`] : []),
  ]
  return parts.join(', ') || 'nothing'
}

const changesText = (changes: ActionChanges) => {
  if ('decidedBy' in changes) return `whatever its \`${changes.decidedBy}\` function returns`
  if ('fromInput' in changes) return changes.fromInput.join(', ')
  return Object.entries(changes.to)
    .map(([key, value]) => `${key} to ${JSON.stringify(value)}`)
    .join(', ')
}

/** The SDK's own messages are the same everywhere, so only the app's are printed. */
const failureText = ({ code, message, onlyIf }: InspectedFailure) =>
  [
    code,
    message === undefined || ownErrors.includes(code) ? '' : JSON.stringify(message),
    onlyIf === undefined ? '' : `(only if ${onlyIf})`,
  ]
    .filter(Boolean)
    .join(' ')

const operationText = (name: string, operation: InspectedOperation) =>
  [
    `${name} needs the grant ${operation.grant}`,
    `  takes    ${inputText(operation)}`,
    ...(operation.changes ? [`  changes  ${changesText(operation.changes)}`] : []),
    `  fails    ${operation.failures.map(failureText).join(', ')}`,
  ].join('\n')

const inspectionText = ({ model, fields, operations }: Inspection) => {
  const width = Math.max(0, ...Object.keys(fields).map((key) => key.length))
  const lines = Object.entries(fields).map(
    ([key, field]) => `  ${key.padEnd(width)}  ${fieldText(field)}`,
  )
  return [
    [model, ...lines].join('\n'),
    ...Object.entries(operations).map(([name, operation]) => operationText(name, operation)),
  ].join('\n\n')
}

/**
 * Says what a model does: its fields, and for each operation the grant it
 * needs, what it takes, what it changes and how it can fail. It reads the same
 * definition the app runs, so it cannot go out of date. The result is plain
 * data, and `String(inspect(Contact))` is the same as readable text.
 *
 * It is for the people and agents who build the app. It names private fields
 * and their defaults, so don't send it to callers.
 *
 * @experimental
 */
export const inspect = ({ definition }: AnyModel): Inspection => {
  const { name, fields, actions, rejects, query } = definition
  const editable = Object.fromEntries(
    Object.entries(fields).filter(([, { settings }]) => settings.access === 'editable'),
  )
  const operation = (
    grant: string,
    facts: Omit<InspectedOperation, 'grant' | 'failures'>,
    also: ReadonlyArray<ErrorClass> = [],
  ): InspectedOperation => {
    // Every write checks its input before it reaches the database.
    const checked = facts.onRecord || facts.changes ? [InvalidInput] : []
    const failures = [AccessDenied, ...checked, ...(rejects.get(grant) ?? []), ...also]
    return { grant, ...facts, failures: failures.map(inspectFailure) }
  }
  const fromInput = Object.keys(editable)
  const read = (also?: ReadonlyArray<ErrorClass>, input?: InspectedOperation['input']) =>
    operation(
      `List${name}`,
      { onRecord: false, filters: [...query.keys], ...(input ? { input } : {}) },
      also,
    )
  const choice = { nullable: false, required: false }

  const inspection: Inspection = {
    model: name,
    fields: mapFields(fields, inspectField),
    operations: {
      create: operation(`Create${name}`, {
        onRecord: false,
        input: inputs(editable, ({ settings }) => !settings.optional && settings.default === undefined),
        changes: { fromInput },
      }),
      update: operation(`Update${name}`, {
        onRecord: true,
        input: inputs(editable, () => false),
        changes: { fromInput },
      }),
      delete: operation(`Delete${name}`, { onRecord: true, input: {} }),
      find: operation(`Find${name}`, {
        onRecord: false,
        input: { id: { type: 'id', nullable: false, of: name, required: true } },
      }),
      list: read(),
      paginate: read([], {
        limit: { ...choice, type: 'integer', min: 1, max: maxPage },
        after: { ...choice, type: 'text' },
        page: { ...choice, type: 'integer', min: 1 },
      }),
      stream: read(),
      first: read([NotFound]),
      count: read(),
      exists: read(),
      ...Object.fromEntries(
        actions.map((action) => [
          action.key,
          operation(action.operation, {
            onRecord: true,
            ...actionInput(action.takes),
            changes: plainChanges(action.changes),
          }),
        ]),
      ),
    },
  }
  // Not enumerable, so the data stays plain when it is copied, compared or sent as JSON.
  return Object.defineProperty(inspection, 'toString', { value: () => inspectionText(inspection) })
}
