import type { OutlinedOperation } from '@ta-sdk/interop/http'
import type { ListOperation, Operation } from './operation.ts'

type Outline = ReadonlyArray<OutlinedOperation>
type OutlinedField = NonNullable<OutlinedOperation['fields']>[string]

/** One value of a record, such as `amount`, and what it may be. */
export interface Field extends OutlinedField {
  readonly name: string
}

/** One value a person fills in. */
export interface InputField extends Field {
  readonly required: boolean
}

/** A record of any model. Beside these it has the model's own fields. */
export type Saved = Readonly<Record<string, unknown>> & {
  readonly id: string
  readonly revision: number
}

/** One thing a person may do with a model, such as `win`. */
export interface Change {
  /** What it is called on the model, such as `win`. */
  readonly key: string
  /** `delete` is for good. `reversible` can be undone. */
  readonly kind: OutlinedOperation['kind']
  /** For `useOperation`. */
  readonly operation: Operation
  /** What a person fills in. Empty when one click is enough. */
  readonly inputs: ReadonlyArray<InputField>
  /** The values it always sets, such as `{ stage: 'won' }`. Empty when its own code decides. */
  readonly sets: Readonly<Record<string, unknown>>
  /** Whether the record already has every value this always sets, so a button would do nothing. */
  readonly isDone: (record: Saved) => boolean
  /** What `operation` takes: the filled in values, and the record as this person saw it. */
  readonly inputFrom: (values: Readonly<Record<string, unknown>>, record?: Saved) => object
}

/** The link that decides which branch a record is in. */
export interface Within {
  /** Its name, such as `unitId`. */
  readonly link: string
  /** The model whose records are below one another, and its own link. Missing when the API cannot list it. */
  readonly tree: { readonly list: ListOperation; readonly parent: string } | undefined
}

/** What one model has to show, and what may be done with it. */
export interface Model {
  readonly name: string
  /** Everything a caller reads, in the order of the model. */
  readonly fields: ReadonlyArray<Field>
  /** What people call a record by: the first `text` of the model. */
  readonly title: Field | undefined
  /**
   * Where a record stands, such as open or won: the first `oneOf` that an action always sets,
   * or that nobody fills in.
   */
  readonly state: Field | undefined
  /** Every other field that fits a row. A text that may pass 200 characters does not. */
  readonly columns: ReadonlyArray<Field>
  readonly list: ListOperation
  readonly count: Operation | undefined
  /** Adds up, averages and compares what the records hold. */
  readonly aggregate: Operation | undefined
  readonly create: Change | undefined
  /** What needs something filled in: `update`, and actions that take input. */
  readonly forms: ReadonlyArray<Change>
  /** Actions that one click runs. */
  readonly actions: ReadonlyArray<Change>
  readonly remove: Change | undefined
  /** Missing when only a role for the whole company reaches the model. */
  readonly within: Within | undefined
}

const named = <F extends OutlinedField>(fields: Readonly<Record<string, F>> = {}) =>
  Object.entries(fields).map(([name, field]) => ({ ...field, name }))

const longestInRow = 200

/** Where the operation wants what was filled in. */
const inputFrom =
  (key: string, takesValues: boolean): Change['inputFrom'] =>
  (values, record) => {
    if (!record) return values
    const { id, revision } = record
    if (!takesValues) return { id, revision }
    return { id, revision, [key === 'update' ? 'changes' : 'input']: values }
  }

const changeFrom = (
  { name, key = name, kind, input, sets = {} }: OutlinedOperation,
  operations: Readonly<Record<string, Operation>>,
): Change => {
  const values = Object.entries(sets)
  return {
    key,
    kind,
    operation: operations[name]!,
    inputs: named(input),
    sets,
    isDone: (record) => values.length > 0 && values.every(([field, value]) => record[field] === value),
    inputFrom: inputFrom(key, input !== undefined),
  }
}

/** Whether people see where a record stands by this field. */
const isState = ({ name, type }: Field, its: Outline) => {
  if (type !== 'oneOf') return false
  if (its.some(({ sets = {} }) => name in sets)) return true
  // `create` and `update` take every field that may be filled in, so one of them has to be there to tell.
  const filled = its.filter(({ key }) => key === 'create' || key === 'update')
  return filled.length > 0 && filled.every(({ input = {} }) => !(name in input))
}

const withinOf = (
  { within: link, fields }: OutlinedOperation,
  outline: Outline,
  operations: Readonly<Record<string, Operation>>,
): Within | undefined => {
  if (link === undefined) return undefined
  const list = outline.find(({ model, key }) => model === fields?.[link]?.of && key === 'list')
  const parent = list?.within
  return { link, tree: parent === undefined ? undefined : { list: operations[list!.name] as ListOperation, parent } }
}

const readModel = (
  name: string,
  outline: Outline,
  operations: Readonly<Record<string, Operation>>,
): Model | undefined => {
  const its = outline.filter(({ model }) => model === name)
  const called = (key: string) => its.find((one) => one.key === key)
  const change = (key: string) => {
    const found = called(key)
    return found && changeFrom(found, operations)
  }
  const list = called('list')
  if (!list) return undefined
  const count = called('count')
  const aggregate = called('aggregate')
  const fields = named(list.fields)
  const title = fields.find(({ type }) => type === 'text')
  const actions = its
    // A button that nobody can fill in the right input for would only be refused.
    .filter(({ key, kind, undescribed }) => kind === 'change' && key !== 'update' && !undescribed)
    .map((one) => changeFrom(one, operations))
  const update = change('update')
  return {
    name,
    fields,
    title,
    state: fields.find((field) => isState(field, its)),
    columns: fields.filter(
      (field) => field !== title && !(field.type === 'text' && (field.max ?? 0) > longestInRow),
    ),
    list: operations[list.name] as ListOperation,
    count: count && operations[count.name],
    aggregate: aggregate && operations[aggregate.name],
    create: change('create'),
    forms: [...(update ? [update] : []), ...actions].filter(({ inputs }) => inputs.length > 0),
    actions: actions.filter(({ inputs }) => inputs.length === 0),
    remove: change('delete'),
    within: withinOf(list, outline, operations),
  }
}

const closedToBranches = new WeakSet<Pick<Operation, 'operation'>>()

/** Whether an outline said that no role in a branch can run this operation. */
export const isClosedToBranches = (operation: Pick<Operation, 'operation'>) => closedToBranches.has(operation)

/**
 * Reads what each model has to show from `Api.outline`, for pages that draw themselves.
 * `client` is the typed client of the same API. A model without `list` has no page, so it is
 * left out. From then on `isAllowed` also knows which operations no role in a branch can run.
 *
 * @experimental
 */
export const readModels = (outline: Outline, client: object): ReadonlyArray<Model> => {
  const operations = client as Readonly<Record<string, Operation>>
  for (const { name, model, within } of outline) {
    if (model !== undefined && within === undefined) closedToBranches.add(operations[name]!)
  }
  const names = new Set(outline.flatMap(({ model }) => model ?? []))
  return [...names].flatMap(
    (name) => readModel(name, outline, operations) ?? [],
  )
}
