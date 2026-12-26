import type { Field, ItemOf, ListOperation, Model } from '@ta-sdk/react'

type Query = Readonly<Record<string, string>>

export interface Sort {
  readonly by: string
  readonly direction: 'asc' | 'desc'
}

/** The name in the address that holds the order. A minus in front means highest first. */
const sortName = 'sort'
const newestFirst: Sort = { by: 'createdAt', direction: 'desc' }

/** An id says nothing to people, and a long text has no order anybody looks for. */
export const canSortBy = ({ type }: Field) => type !== 'id'

/** What the filter menu offers. The state has its own tabs. */
export const filtersOf = ({ fields, state }: Model) =>
  fields.filter((field) => field !== state && ['oneOf', 'boolean', 'id'].includes(field.type))

/** The value to ask the app for, or `undefined` when the address holds something this field never is. */
const askedValue = ({ type, choices = [] }: Field, text: string | undefined) => {
  if (!text) return undefined
  if (type === 'boolean') return { true: true, false: false }[text]
  if (type === 'oneOf' && !choices.includes(text)) return undefined
  return text
}

export type ListQuery = ReturnType<typeof readQuery>

const noTrees: ReadonlySet<string> = new Set()

/**
 * Somebody may have typed the address, so whatever does not fit the model is left out. A record
 * of a model in `trees` stands for itself and everything below it, as a region does for its branches.
 */
export const readQuery = (model: Model, query: Query, trees = noTrees) => {
  const chosen = (fields: ReadonlyArray<Field>) =>
    Object.fromEntries(
      fields.flatMap((field) => {
        const value = askedValue(field, query[field.name])
        if (value === undefined) return []
        return [[field.name, field.of && trees.has(field.of) ? { within: value } : value]]
      }),
    )
  const [, minus, by = ''] = /^(-?)(.+)$/.exec(query[sortName] ?? '') ?? []
  const field = model.fields.find(({ name }) => name === by)
  const isKnown = by === newestFirst.by || (field !== undefined && canSortBy(field))
  const sort: Sort = isKnown ? { by, direction: minus ? 'desc' : 'asc' } : newestFirst
  return {
    /** Without the state, for counting how many each state has. */
    filters: chosen(filtersOf(model)),
    state: chosen(model.state ? [model.state] : []),
    sort,
  }
}

/** What records can be narrowed by: a state, a link, a choice, or yes or no. */
type Narrowing<Item> = {
  [Name in keyof Item]-?: string extends Item[Name]
    ? never
    : NonNullable<Item[Name]> extends string | boolean
      ? Name
      : never
}[keyof Item]

/**
 * Filters that the app itself wrote, such as `{ stage: 'won' }`, as the address of a list has them.
 * One that the records do not have is a type error.
 */
export type FiltersOf<Op extends ListOperation> = 0 extends 1 & ItemOf<Op>
  ? Query
  : {
      readonly [Name in Exclude<Narrowing<ItemOf<Op>>, 'id'>]?: `${NonNullable<ItemOf<Op>[Name]>}`
    }

/**
 * Reads filters that the app itself wrote. A mistake in one throws, because a number would then
 * cover more than its label says. An address comes from a visitor, and `readQuery` forgives.
 */
export const readFilters = (model: Model, query: Query, trees = noTrees) => {
  const fields = [...(model.state ? [model.state] : []), ...filtersOf(model)]
  for (const [name, text] of Object.entries(query)) {
    const field = fields.find((one) => one.name === name)
    if (!field) {
      const known = fields.map((one) => one.name).join(', ') || 'nothing'
      throw new Error(`${model.name} cannot be filtered by ${name}. It can be by: ${known}.`)
    }
    if (askedValue(field, text) === undefined) {
      const known = field.type === 'boolean' ? 'true, false' : (field.choices?.join(', ') ?? 'an ID')
      throw new Error(`The filter ${name} of ${model.name} is “${text}”. It can be: ${known}.`)
    }
  }
  const { filters, state } = readQuery(model, query, trees)
  return { ...filters, ...state }
}

/** The same query with one value changed. Without a value, that one goes. */
export const withValue = (query: Query, name: string, value: string | undefined): Query => {
  const { [name]: _, ...others } = query
  return value ? { ...others, [name]: value } : others
}

export const withSort = (query: Query, { by, direction }: Sort): Query =>
  withValue(query, sortName, `${direction === 'desc' ? '-' : ''}${by}`)

/** The links a new record starts with: a list of one company is where somebody adds a deal of it. */
export const linksToFill = ({ create }: Model, query: Query): Query => {
  // Not every link of the model: the app may set one by itself, and then refuses it from anybody else.
  const links = create?.inputs.filter(({ type }) => type === 'id') ?? []
  return Object.fromEntries(links.flatMap(({ name }) => (query[name] ? [[name, query[name]]] : [])))
}
