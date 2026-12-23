import * as Schema from 'effect/Schema'

type Access = 'private' | 'readonly' | 'editable'

interface Settings {
  /** What the author wrote, such as `email`. Several types can share a column type. */
  readonly type: 'text' | 'email' | 'boolean'
  readonly min?: number
  readonly max?: number
  readonly access: Access
  readonly unique: boolean
  readonly optional: boolean
  readonly default: unknown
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
> {
  declare readonly '~types': { value: T; optional: Optional; defaulted: Defaulted; access: A }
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

  readonly(): Field<T, Optional, Defaulted, 'readonly'> {
    return this.#with({ access: 'readonly' })
  }
  editable(): Field<T, Optional, Defaulted, 'editable'> {
    return this.#with({ access: 'editable' })
  }
  optional(): Field<T, true, Defaulted, A> {
    return this.#with({ optional: true })
  }
  /** Used when a create leaves the field out. */
  default(value: T): Field<T, Optional, true, A> {
    return this.#with({ default: value })
  }
  /** One record per value within a workspace, or per owner in an app without one. */
  unique(): Field<T, Optional, Defaulted, A> {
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

export type AnyField = Field<any, boolean, boolean, Access>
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
