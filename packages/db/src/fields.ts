import type { SQLiteTable } from 'drizzle-orm/sqlite-core'
import * as Schema from 'effect/Schema'
import * as SchemaTransformation from 'effect/SchemaTransformation'
import { checkedJson } from './json.ts'

type Access = 'private' | 'readonly' | 'editable'

/** How the database keeps a value. Several field types can share one. */
type Column = 'text' | 'integer' | 'real' | 'boolean' | 'instant' | 'json'

interface Settings {
  /** What the author wrote, such as `email`. */
  readonly type:
    | 'json'
    | 'text'
    | 'email'
    | 'url'
    | 'integer'
    | 'number'
    | 'boolean'
    | 'date'
    | 'datetime'
    | 'oneOf'
    | 'id'
  /** The model a `belongsTo` field points to. Its own model has no table yet while it is declared. */
  readonly target?: Target | OwnModel
  /** What `oneOf` allows. */
  readonly choices?: ReadonlyArray<string>
  /** Characters for text, the value itself for numbers. */
  readonly min?: number
  readonly max?: number
  readonly access: Access
  readonly unique: boolean
  /** Whether a deleted record keeps its unique value reserved. */
  readonly includeDeleted: boolean
  readonly optional: boolean
  readonly nullable: boolean
  readonly default: unknown
}

/** What `.access({ within })` says about a model: which records are in one branch. */
export interface BranchRule {
  /** The link it names, as stored, such as `unitId`. */
  readonly link: string
  /** Holds the ID that must be in the branch: the link, or `id` when the model is itself the tree. */
  readonly column: string
  readonly tree: Tree
}

/** A model whose records are below one another, along the link `field`. */
export interface Tree {
  readonly table: SQLiteTable & Record<string, any>
  readonly field: string
}

/** What a relationship needs from the model it points to. */
export interface Target {
  readonly name: string
  readonly prefix: string
  readonly table: SQLiteTable & Record<string, any>
  readonly recoverable: boolean
  /** Its link to itself, when callers can read exactly one. That one says what is below a record. */
  readonly tree?: string | undefined
  /** Missing when only a role for the whole scope reaches the model. */
  readonly access?: BranchRule | undefined
}

/** The model a field belongs to, as the target of `belongsTo(itself)`. */
type OwnModel = Pick<Target, 'name' | 'prefix'>

/** Whether a field points to its own model, so that its records form a tree. */
export const isOwnLink = ({ settings: { target } }: AnyField) => target !== undefined && !('table' in target)

/** A field that points to a model. */
export interface Link {
  readonly field: string
  readonly target: Target
  /** Whether it points to its own model. */
  readonly own: boolean
}

/**
 * The tree that `within` follows for this link of the model `own`: the link's own when it
 * points to its own model, and otherwise that of the model it points to. Not every one has a tree.
 * `access` says which records of that tree are in one branch.
 */
export const treeOf = (
  key: string,
  { settings: { target } }: AnyField,
  own: Pick<Target, 'table' | 'access'>,
) => {
  if (!target) return undefined
  if (!('table' in target)) return { table: own.table, field: key, of: undefined, access: own.access }
  if (target.tree === undefined) return undefined
  return { table: target.table, field: target.tree, of: target.name, access: target.access }
}

/**
 * `limited` fields take `.min()` and `.max()`, and so do `searched` ones, which a filter can also
 * look inside with `contains`. `ordered` ones have a before and an after. A link is stored under
 * its name with `Id` added. A `treeLink` points to another model whose records form a tree that
 * callers see.
 */
type Kind = 'json' | 'plain' | 'limited' | 'searched' | 'ordered' | LinkKind
export type LinkKind = 'link' | 'treeLink'

export const isNumeric = (type: Settings['type']) => type === 'integer' || type === 'number'
/** Whether a filter can ask for a lowest and a highest value. */
export const isOrdered = (type: Settings['type']) =>
  isNumeric(type) || type === 'date' || type === 'datetime'
/** Whether a filter can look for a part of the value. */
export const isSearched = (type: Settings['type']) => type === 'text' || type === 'email'

/**
 * One immutable model field. Each modifier returns a new field. A field is
 * private to the server until `.readonly()` or `.editable()`.
 */
export class Field<
  T,
  Optional extends boolean = false,
  Defaulted extends boolean = false,
  A extends Access = 'private',
  K extends Kind = 'plain',
  KeepsDeleted extends boolean = false,
> {
  declare readonly '~types': {
    value: T
    optional: Optional
    defaulted: Defaulted
    access: A
    kind: K
    keepsDeleted: KeepsDeleted
  }
  readonly column: Column
  /** Checks a value, and `null` too when the field is nullable. */
  readonly schema: Schema.Codec<T>
  /** Checks only the type, so a filter can go past the limits. */
  readonly type: Schema.Codec<any>
  readonly settings: Settings
  /** The same check without `null`, so limits can still be added to it. */
  readonly #filled: Schema.Codec<any>

  constructor(column: Column, filled: Schema.Codec<any>, settings: Settings, type = filled) {
    this.column = column
    this.type = type
    this.#filled = filled
    this.schema = settings.nullable ? Schema.NullOr(filled) : filled
    this.settings = settings
    const { min, max, default: value } = settings
    if (min !== undefined && max !== undefined && min > max) {
      throw new TypeError(`No ${settings.type} fits a minimum of ${min} and a maximum of ${max}.`)
    }
    // Checked after every modifier, because a limit can also come after the default.
    if (value !== undefined) this.#check(value)
  }

  #check(value: unknown) {
    try {
      return Schema.decodeUnknownSync(this.schema, { onExcessProperty: 'error' })(value)
    } catch (cause) {
      const { type } = this.settings
      throw new TypeError(`This ${type} field does not allow its default: ${String(cause)}`, { cause })
    }
  }

  #with<F>(settings: Partial<Settings>, filled: Schema.Codec<any> = this.#filled): F {
    return new Field(this.column, filled, { ...this.settings, ...settings }, this.type) as F
  }

  readonly(): Field<T, Optional, Defaulted, 'readonly', K, KeepsDeleted> {
    return this.#with({ access: 'readonly' })
  }
  editable(): Field<T, Optional, Defaulted, 'editable', K, KeepsDeleted> {
    return this.#with({ access: 'editable' })
  }
  /** May be left out. An empty field is then missing from the record, unless it is also nullable. */
  optional(): Field<T, true, Defaulted, A, K, KeepsDeleted> {
    return this.#with({ optional: true })
  }
  /** May be `null`, which clears it. An empty field always reads as `null`. */
  nullable(): Field<T | null, Optional, Defaulted, A, K, KeepsDeleted> {
    return this.#with({ nullable: true })
  }
  /** Used when a create leaves the field out. */
  default(value: T): Field<T, Optional, true, A, K, KeepsDeleted> {
    // A `Date` can be changed later, so the field keeps its own copy.
    return this.#with({ default: structuredClone(this.#check(value)) })
  }
  /**
   * One record per value within a workspace, or per owner in an app without one. Empty fields
   * never clash. On a `.recoverable()` model a deleted record frees its value, unless you say
   * `{ includeDeleted: true }`. Then only `forceDelete` frees it.
   */
  unique<Keeps extends boolean = false>(
    this: K extends 'json' ? never : Field<T, Optional, Defaulted, A, K, KeepsDeleted>,
    { includeDeleted }: { readonly includeDeleted?: Keeps } = {},
  ): Field<T, Optional, Defaulted, A, K, Keeps> {
    if (this.settings.type === 'json') throw new TypeError('A JSON field cannot be unique.')
    return this.#with({ unique: true, includeDeleted: includeDeleted ?? false })
  }
  /** Shortest text or lowest number allowed. */
  min(
    this: Field<T, Optional, Defaulted, A, 'limited' | 'searched', KeepsDeleted>,
    limit: number,
  ): Field<T, Optional, Defaulted, A, K, KeepsDeleted> {
    const { type, min = limit } = this.settings
    checkLimit(type, limit)
    const check = isNumeric(type) ? Schema.isGreaterThanOrEqualTo(limit) : Schema.isMinCodePoints(limit)
    return this.#with({ min: Math.max(limit, min) }, this.#filled.check(check as never))
  }
  /** Longest text or highest number allowed. */
  max(
    this: Field<T, Optional, Defaulted, A, 'limited' | 'searched', KeepsDeleted>,
    limit: number,
  ): Field<T, Optional, Defaulted, A, K, KeepsDeleted> {
    const { type, max = limit } = this.settings
    checkLimit(type, limit)
    const check = isNumeric(type) ? Schema.isLessThanOrEqualTo(limit) : Schema.isMaxCodePoints(limit)
    return this.#with({ max: Math.min(limit, max) }, this.#filled.check(check as never))
  }
}

const checkLimit = (type: Settings['type'], limit: number) => {
  if (type === 'number') {
    if (!Number.isFinite(limit)) throw new TypeError(`A number limit must be finite, not ${limit}.`)
  } else if (type === 'integer') {
    if (!Number.isSafeInteger(limit)) {
      throw new TypeError(`An integer limit must be a whole number, not ${limit}.`)
    }
  } else if (!Number.isSafeInteger(limit) || limit < 0) {
    throw new TypeError(`A limit of ${type} must be a number of characters, not ${limit}.`)
  }
}

const plain = (type: Settings['type']): Settings => ({
  type,
  access: 'private',
  unique: false,
  includeDeleted: false,
  optional: false,
  nullable: false,
  default: undefined,
})

type Limited<T> = Field<T, false, false, 'private', 'limited'>
type Searched = Field<string, false, false, 'private', 'searched'>

const isDay = (value: string) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const day = new Date(`${value}T00:00:00.000Z`)
  // JavaScript turns 30 February into 2 March, so the day must come back the same.
  return !Number.isNaN(day.getTime()) && day.toISOString().startsWith(value)
}

/** Full ISO text with a zone. `Date` alone also takes `May 6`, and moves 30 February to March. */
export const isMoment = (value: string) =>
  /^\d{4}-\d{2}-\d{2}T([01]\d|2[0-3]):[0-5]\d(:[0-5]\d(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/.test(value) &&
  isDay(value.slice(0, 10))

/**
 * `URL` alone also accepts `javascript:` links. It drops spaces, line breaks
 * and invisible characters without a word, and reads `\` and a third slash as
 * something else, so the address would open another page than it shows.
 */
const isWebAddress = (value: string) =>
  /^https?:\/\/(?!\/)[^\s\\\p{Cc}\p{Cf}\p{Cs}]+$/iu.test(value) && URL.canParse(value)

/** A broken character, half of a pair, would come back from the database as another one. */
export const wholeText = Schema.String.check(
  Schema.makeFilter((value: string) => value.isWellFormed(), {
    expected: 'text without broken characters',
  }),
)

export const text: Searched = new Field('text', wholeText, plain('text'))
export const email: Searched = new Field(
  'text',
  wholeText.check(
    Schema.isPattern(/^[^\s@]+@[^\s@]+\.[^\s@]+$/, {
      expected: 'an email address such as sam@example.com',
    }),
  ),
  plain('email'),
)
/** A full `http` or `https` address, kept as the text the caller sent. */
export const url: Limited<string> = new Field(
  'text',
  Schema.String.check(
    Schema.makeFilter(isWebAddress, { expected: 'a web address such as https://example.com' }),
  ),
  plain('url'),
)
/** The database has no minus zero, so a record must not hold one either. */
const withoutMinusZero = (schema: Schema.Codec<number>) =>
  schema.pipe(
    Schema.decode(SchemaTransformation.transform({ decode: (value) => value + 0, encode: (value) => value })),
  )

/** A whole number that JavaScript holds exactly, so up to about 9 quadrillion. */
export const integer: Limited<number> = new Field(
  'integer',
  withoutMinusZero(Schema.Int),
  plain('integer'),
)
/** Any finite number. */
export const number: Limited<number> = new Field(
  'real',
  withoutMinusZero(Schema.Finite),
  plain('number'),
)
export const boolean: Field<boolean> = new Field('boolean', Schema.Boolean, plain('boolean'))
type SameShape<S extends Schema.Codec<NonNullable<Schema.Json>>> =
  [S['Type']] extends [S['Encoded']]
    ? [S['Encoded']] extends [S['Type']]
      ? S
      : never
    : never

/** A plain JSON value. Only .nullable() allows null in place of the whole value. */
export const json = <S extends Schema.Codec<NonNullable<Schema.Json>>>(
  schema: S & SameShape<S>,
): Field<S['Type'], false, false, 'private', 'json'> =>
  new Field('json', checkedJson(schema), plain('json'))

/** A calendar day with no time or time zone, as text such as `'2026-12-23'`. */
export const date: Field<string, false, false, 'private', 'ordered'> = new Field(
  'text',
  Schema.String.check(Schema.makeFilter(isDay, { expected: 'a real day written as YYYY-MM-DD' })),
  plain('date'),
)
/** One moment in time, as a `Date`. It keeps milliseconds and no time zone. */
export const datetime: Field<Date, false, false, 'private', 'ordered'> = new Field('instant', Schema.Date, plain('datetime'))
/** One of the given texts, as in `oneOf('lead', 'customer')`. */
export const oneOf = <const Choices extends readonly [string, ...Array<string>]>(
  ...choices: Choices
): Field<Choices[number]> => {
  if (choices.length === 0 || new Set(choices).size !== choices.length) {
    throw new TypeError('oneOf needs at least one choice, and each choice once.')
  }
  return new Field('text', Schema.Literals(choices), { ...plain('oneOf'), choices })
}

/** What a new record holds when the caller leaves the field out. `undefined` means nothing. */
export const startOf = ({ settings }: AnyField): unknown => {
  if (settings.default === undefined && settings.optional && settings.nullable) return null
  return structuredClone(settings.default)
}

/** What the IDs of a model start with, before the underscore. */
export const prefixOf = (model: string) => model.charAt(0).toLowerCase() + model.slice(1)

/** What every ID of the model with this prefix looks like. */
export const isIdOf = (prefix: string) => new RegExp(`^${prefix}_.`)

const idOf = (prefix: string) => Schema.String.check(Schema.isPattern(isIdOf(prefix)))

/** Stands for the ID of the model being declared, until `model` knows its name. */
interface OwnId {
  readonly '~itself': true
}

/** The model being declared, for a link to another record of the same model: `belongsTo(itself)`. */
export const itself: { readonly isId: (value: any) => value is OwnId; readonly definition: 'itself' } =
  Object.freeze({ isId: (_: unknown): _ is OwnId => false, definition: 'itself' })

/**
 * Points to one record of another model in the same workspace. The field is
 * stored and read as an ID: `company: belongsTo(Company)` gives `companyId`.
 * The database refuses an ID that is not there or belongs to a deleted record, and
 * refuses to delete a record for good while others still point to it.
 *
 * `parent: belongsTo(itself).nullable()` points to another record of the same model. Those
 * records form a tree, so one can never end up under itself.
 */
export const belongsTo = <
  M extends { readonly isId: (value: any) => boolean; readonly definition: Target | 'itself' },
>({
  definition,
}: M): Field<Id<M>, false, false, 'private', HasTree<M> extends true ? 'treeLink' : 'link'> => {
  if (definition === 'itself') {
    const target = { name: 'itself', prefix: 'itself' }
    return new Field('text', idOf('itself') as never, { ...plain('id'), target })
  }
  const { name, prefix, table, recoverable, tree, access } = definition
  const target = { name, prefix, table, recoverable, tree, access }
  return new Field('text', idOf(prefix) as never, { ...plain('id'), target })
}

export type AnyField = Field<any, boolean, boolean, Access, Kind, boolean>
export type Fields = Readonly<Record<string, AnyField>>

type Of<F extends AnyField> = F['~types']
type Flat<T> = { [K in keyof T]: T[K] } & {}
type May<T> = [T] extends [true] ? true : false
/** Whether a record can lack the field. An empty nullable field is there, as `null`. */
type Missing<F extends AnyField> = null extends Of<F>['value'] ? false : May<Of<F>['optional']>

/** What a caller may send to `create`: editable fields only. */
export type CreateInput<F extends Fields> = Flat<
  {
    readonly [K in keyof F as Of<F[K]>['access'] extends 'editable'
      ? true extends May<Of<F[K]>['optional']> | May<Of<F[K]>['defaulted']> ? never : K
      : never]: Of<F[K]>['value']
  } & {
    readonly [K in keyof F as Of<F[K]>['access'] extends 'editable'
      ? true extends May<Of<F[K]>['optional']> | May<Of<F[K]>['defaulted']> ? K : never
      : never]?: Of<F[K]>['value']
  }
>

/** What a caller may send to `update`: any editable fields. Fields left out stay as they are. */
export type Changes<F extends Fields> = Partial<CreateInput<F>>

/** The names of the fields a caller may set. */
export type EditableKey<F extends Fields> = {
  [K in keyof F]: Of<F[K]>['access'] extends 'editable' ? K : never
}[keyof F]

/** What an action may change: any field of the model, private ones included. */
export type Patch<F extends Fields> = { readonly [K in keyof F]?: Of<F[K]>['value'] }

/** The chosen fields as a caller supplies them. Only optional fields may be left out. */
export type Selected<F extends Fields, K> = Flat<
  {
    readonly [P in K & keyof F as May<Of<F[P]>['optional']> extends true ? never : P]: Of<
      F[P]
    >['value']
  } & {
    readonly [P in K & keyof F as May<Of<F[P]>['optional']> extends true ? P : never]?: Of<
      F[P]
    >['value']
  }
>

/** The ID of one model's records, such as `contact_1f0c`. Another model's ID does not fit. */
export type IdOf<Name extends string> = `${Uncapitalize<Name>}_${string}`

/** The ID type of a model, as in `Id<typeof Contact>`. */
export type Id<M extends { readonly isId: (value: any) => boolean }> = M['isId'] extends (
  value: any,
) => value is infer I
  ? I
  : never

/** A `belongsTo(itself)` field, now that the name of its model is known. */
type Named<F extends AnyField, Name extends string> =
  F extends Field<infer T, infer Optional, infer Defaulted, infer A, 'link', infer Keeps>
    ? OwnId extends T
      ? Field<IdOf<Name> | Exclude<T, OwnId>, Optional, Defaulted, A, 'link', Keeps>
      : F
    : F

/** The fields as stored and read. A relationship named `company` becomes `companyId`. */
export type Stored<Declared extends Fields, Name extends string> = {
  readonly [K in keyof Declared as Of<Declared[K]>['kind'] extends LinkKind
    ? `${K & string}Id`
    : K]: Named<Declared[K], Name>
}

/** The fields that point to their own model. */
export type OwnLink<Name extends string, F extends Fields> = {
  [K in keyof F]: Of<F[K]>['kind'] extends LinkKind
    ? NonNullable<Of<F[K]>['value']> extends IdOf<Name>
      ? K
      : never
    : never
}[keyof F]

export type IsOne<T> = [T] extends [never]
  ? false
  : (T extends unknown ? (value: T) => void : never) extends (value: infer All) => void
    ? [T] extends [All]
      ? true
      : false
    : false

type Readable<F extends Fields> = {
  [K in keyof F]: Of<F[K]>['access'] extends 'private' ? never : K
}[keyof F]

/** Whether callers see exactly one tree of this model. */
type HasTree<M> = M extends { readonly '~related'?: infer Facts }
  ? NonNullable<Facts> extends { readonly name: infer Name extends string; readonly fields: infer F extends Fields }
    ? IsOne<OwnLink<Name, F> & Readable<F>>
    : false
  : false

export const stored = <const Declared extends Fields, const Name extends string>(
  model: Name,
  declared: Declared,
): Stored<Declared, Name> => {
  const entries = Object.entries(declared).map(([key, field]) => {
    if (!isOwnLink(field)) return [field.settings.target ? `${key}Id` : key, field] as const
    const { nullable, optional } = field.settings
    if (!nullable && !optional) {
      throw new TypeError(
        `${model}.${key} must point to another ${model}, so the first one could never be created. Add .nullable().`,
      )
    }
    const target = { name: model, prefix: prefixOf(model) }
    return [`${key}Id`, new Field('text', idOf(target.prefix), { ...field.settings, target })] as const
  })
  const names = entries.map(([key]) => key)
  const twice = names.find((key, index) => names.indexOf(key) !== index)
  if (twice) throw new TypeError(`${model} has two fields that are both stored as ${twice}.`)
  return Object.fromEntries(entries) as Stored<Declared, Name>
}

/** What a caller may read: system fields, and fields marked readonly or editable. */
export type PublicRecord<F extends Fields, Name extends string = string> = Flat<
  {
    readonly id: IdOf<Name>
    readonly revision: number
    readonly createdAt: Date
    readonly updatedAt: Date
  } & {
    readonly [K in keyof F as Of<F[K]>['access'] extends 'private'
      ? never
      : Missing<F[K]> extends true ? never : K]: Of<F[K]>['value']
  } & {
    readonly [K in keyof F as Of<F[K]>['access'] extends 'private'
      ? never
      : Missing<F[K]> extends true ? K : never]?: Of<F[K]>['value']
  }
>
