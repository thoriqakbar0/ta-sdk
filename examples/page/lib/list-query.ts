import type { Field, Model } from '@ta-sdk/react'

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

/** Every filter of a query, for numbers and charts of some of the records. */
export const filtersIn = (model: Model, query: Query, trees = noTrees) => {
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
