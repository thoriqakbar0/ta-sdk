import type { SQLiteTable } from 'drizzle-orm/sqlite-core'
import * as Schema from 'effect/Schema'

type Access = 'private' | 'readonly' | 'editable'

interface Settings {
  /** What the author wrote, such as `email`. Several types can share a column type. */
  readonly type: 'text' | 'email' | 'boolean' | 'id'
  /** The model a `belongsTo` field points to. */
  readonly target?: Target
  readonly min?: number
  readonly max?: number
  readonly access: Access
  readonly unique: boolean
  readonly optional: boolean
  readonly default: unknown
}

/** What a relationship needs from the model it points to. */
export interface Target {
  readonly name: string
  readonly prefix: string
  readonly table: SQLiteTable & Record<string, any>
}

/**
 * One immutable model field. Each modifier returns a new field. A field is
 * private to the server until `.readonly()` or `.editable()`.
 */
export class Field<
  T,
  Optional extends boolean = false,
  Defaulted extends boolean = false,
  A extends Access = 'private',
  Linked extends boolean = false,
> {
  declare readonly '~types': {
    value: T
    optional: Optional
    defaulted: Defaulted
    access: A
    linked: Linked
  }
  readonly column: 'text' | 'boolean'
  readonly schema: Schema.Codec<T>
  readonly settings: Settings

  constructor(column: 'text' | 'boolean', schema: Schema.Codec<T>, settings: Settings) {
    this.column = column
    this.schema = schema
    this.settings = settings
  }

  #with<F>(settings: Partial<Settings>, schema: Schema.Codec<T> = this.schema): F {
    return new Field(this.column, schema, { ...this.settings, ...settings }) as F
  }

  readonly(): Field<T, Optional, Defaulted, 'readonly', Linked> {
    return this.#with({ access: 'readonly' })
  }
  editable(): Field<T, Optional, Defaulted, 'editable', Linked> {
    return this.#with({ access: 'editable' })
  }
  optional(): Field<T, true, Defaulted, A, Linked> {
    return this.#with({ optional: true })
  }
  /** Used when a create leaves the field out. */
  default(value: T): Field<T, Optional, true, A, Linked> {
    return this.#with({ default: value })
  }
  /** One record per value within a workspace, or per owner in an app without one. */
  unique(): Field<T, Optional, Defaulted, A, Linked> {
    return this.#with({ unique: true })
  }
  /** Shortest text allowed. */
  min(this: Field<string, Optional, Defaulted, A>, length: number): Field<T, Optional, Defaulted, A> {
    const min = Math.max(length, this.settings.min ?? length)
    return this.#with({ min }, this.schema.check(Schema.isMinLength(length)) as never)
  }
  /** Longest text allowed. */
  max(this: Field<string, Optional, Defaulted, A>, length: number): Field<T, Optional, Defaulted, A> {
    const max = Math.min(length, this.settings.max ?? length)
    return this.#with({ max }, this.schema.check(Schema.isMaxLength(length)) as never)
  }
}

const plain = (type: Settings['type']): Settings => ({
  type,
  access: 'private',
  unique: false,
  optional: false,
  default: undefined,
})

export const text = new Field('text', Schema.String, plain('text'))
export const email = new Field(
  'text',
  Schema.String.check(Schema.isPattern(/^[^\s@]+@[^\s@]+\.[^\s@]+$/)),
  plain('email'),
)
export const boolean = new Field('boolean', Schema.Boolean, plain('boolean'))

/**
 * Points to one record of another model in the same workspace. The field is
 * stored and read as an ID: `company: belongsTo(Company)` gives `companyId`.
 * The database refuses an ID that is not there, and refuses to delete a record
 * that others still point to.
 */
export const belongsTo = <M extends { readonly isId: (value: any) => boolean; readonly definition: Target }>({
  definition,
}: M): Field<Id<M>, false, false, 'private', true> => {
  const { name, prefix, table } = definition
  const id = Schema.String.check(Schema.isPattern(new RegExp(`^${prefix}_.`)))
  return new Field('text', id as never, { ...plain('id'), target: { name, prefix, table } })
}

export type AnyField = Field<any, boolean, boolean, Access, boolean>
export type Fields = Readonly<Record<string, AnyField>>

type Of<F extends AnyField> = F['~types']
type Flat<T> = { [K in keyof T]: T[K] } & {}
type May<T> = [T] extends [true] ? true : false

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

/** The fields as stored and read. A relationship named `company` becomes `companyId`. */
export type Stored<Declared extends Fields> = {
  readonly [K in keyof Declared as Of<Declared[K]>['linked'] extends true
    ? `${K & string}Id`
    : K]: Declared[K]
}

export const stored = <const Declared extends Fields>(
  model: string,
  declared: Declared,
): Stored<Declared> => {
  const entries = Object.entries(declared).map(
    ([key, field]) => [field.settings.target ? `${key}Id` : key, field] as const,
  )
  const names = entries.map(([key]) => key)
  const twice = names.find((key, index) => names.indexOf(key) !== index)
  if (twice) throw new TypeError(`${model} has two fields that are both stored as ${twice}.`)
  return Object.fromEntries(entries) as Stored<Declared>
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
      : May<Of<F[K]>['optional']> extends true ? never : K]: Of<F[K]>['value']
  } & {
    readonly [K in keyof F as Of<F[K]>['access'] extends 'private'
      ? never
      : May<Of<F[K]>['optional']> extends true ? K : never]?: Of<F[K]>['value']
  }
>
