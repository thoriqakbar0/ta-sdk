import * as Effect from 'effect/Effect'
import * as Schema from 'effect/Schema'
import { InvalidChange } from './errors.ts'
import type { EditableKey, Fields, Patch, PublicRecord, Selected } from './fields.ts'

/**
 * A named change to one record. `set` is one of:
 *
 * - the new values, as in `{ archived: true }`
 * - the editable fields the caller supplies, as in `['name']`
 * - a pure function from the current record to the new values
 */
export interface Action<F extends Fields> {
  readonly set:
    | Patch<F>
    | ReadonlyArray<EditableKey<F>>
    | ((record: PublicRecord<F>) => Patch<F>)
}

export type Actions<F extends Fields> = Readonly<Record<string, Action<F>>>

/** Names an action for grants and registration. It gives no permission by itself. */
export interface ActionReference {
  readonly model: string
  /** The grant a caller needs, such as `ArchiveContact`. */
  readonly operation: string
}

/**
 * What inference starts from. It is loose on purpose: a stricter shape makes
 * TypeScript give up on the literal types and accept fields the model lacks.
 */
export type ActionShapes<F extends Fields> = Readonly<
  Record<string, { readonly set: object | ((record: PublicRecord<F>) => object) }>
>

/** Shown by the compiler in place of the value that is wrong. */
type Mistake<Message extends string> = { readonly mistake: Message }

type NoOthers<Given, Allowed extends PropertyKey> = {
  readonly [K in Exclude<keyof Given, Allowed>]: Mistake<`${K & string} is not allowed here`>
}

type CheckedSet<F extends Fields, S> = S extends ReadonlyArray<unknown>
  ? ReadonlyArray<EditableKey<F>>
  : S extends (...args: any) => infer P
    ? (record: PublicRecord<F>) => Patch<F> & NoOthers<P, keyof F>
    : Patch<F> & NoOthers<S, keyof F>

/** Checks each action against the model, and its name against the names already taken. */
export type CheckedActions<F extends Fields, A, Taken extends PropertyKey> = {
  readonly [K in keyof A]: K extends Taken
    ? Mistake<`${K & string} already exists on this model`>
    : A[K] extends { readonly set: infer S }
      ? { readonly set: CheckedSet<F, S> } & NoOthers<A[K], 'set'>
      : Action<F>
}

/** What the caller of one action passes. Empty when the action needs nothing. */
export type ActionArguments<F extends Fields, A> = A extends {
  readonly set: ReadonlyArray<infer K>
}
  ? [input: Selected<F, K>]
  : []

/** What else an action can fail with. Only a function can give values nobody checked before. */
export type ActionErrors<A> = A extends { readonly set: (...args: any) => any }
  ? InvalidChange
  : never

/** An action checked against its model and ready to run. */
export interface PreparedAction extends ActionReference {
  readonly key: string
  readonly input: Schema.Codec<object>
  /** The new values, decoded. Refused when the model does not allow them. */
  readonly change: (record: object, input: Values) => Effect.Effect<Values, InvalidChange>
}

type Values = Readonly<Record<string, unknown>>

/** An empty struct would accept any object, so this refuses every key. */
const nothing: Schema.Codec<object> = Schema.Record(Schema.String, Schema.Never)

const strict = { onExcessProperty: 'error' } as const

const isPlainObject = (value: unknown): value is Record<string, unknown> => {
  if (typeof value !== 'object' || value === null) return false
  const prototype = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}

export const prepareAction = (
  model: string,
  fields: Fields,
  patch: Schema.Codec<Values>,
  key: string,
  action: Action<any>,
): PreparedAction => {
  const at = `${model}.${key}`
  // One spelling per action, so two names can never share a grant.
  if (!/^[a-z][A-Za-z0-9]*$/.test(key)) {
    throw new TypeError(`${at} needs a camelCase name of letters and digits.`)
  }
  if (!isPlainObject(action)) throw new TypeError(`${at} must be an object with \`set\`.`)
  // A property nobody reads could be a rule the author believes is enforced.
  const unknown = Object.keys(action).filter((property) => property !== 'set')
  if (unknown.length > 0) {
    throw new TypeError(`${at} has unsupported ${unknown.join(', ')}. An action takes \`set\`.`)
  }
  const { set } = action as Action<any>
  const reference = { model, operation: `${key.charAt(0).toUpperCase()}${key.slice(1)}${model}`, key }

  if (typeof set === 'function') {
    return {
      ...reference,
      input: nothing,
      change: (record) =>
        Effect.suspend(() => {
          const values: unknown = set({ ...record } as never)
          if (!isPlainObject(values)) {
            throw new TypeError(`${at} must return the new values from \`set\`, without a Promise or Effect.`)
          }
          return Schema.decodeUnknownEffect(patch, strict)(values)
        }).pipe(
          // The rejected values may be private, so only the action is named.
          Effect.mapError(
            () => new InvalidChange({ model, action: key }),
          ),
        ),
    }
  }

  if (Array.isArray(set)) {
    if (set.length === 0) throw new TypeError(`${at} selects no fields.`)
    for (const field of set) {
      if (!Object.hasOwn(fields, field)) throw new TypeError(`${at} selects ${field}, which ${model} lacks.`)
      if (fields[field]?.settings.access !== 'editable') {
        throw new TypeError(`${at} selects ${field}, which callers may not set. Make it editable.`)
      }
    }
    const selected = set.map((field: string) => {
      const { schema, settings } = fields[field]!
      return [field, settings.optional ? Schema.optionalKey(schema) : schema]
    })
    return {
      ...reference,
      input: Schema.Struct(Object.fromEntries(selected) as Record<string, Schema.Codec<unknown>>),
      change: (_, input) => Effect.succeed(input),
    }
  }

  if (!isPlainObject(set) || Object.keys(set).length === 0) {
    throw new TypeError(`${at} needs \`set\`: new values, a list of fields or a function.`)
  }
  let values: Values
  try {
    values = Schema.decodeUnknownSync(patch, strict)(set)
  } catch (cause) {
    throw new TypeError(`${at} sets values ${model} does not allow: ${String(cause)}`, { cause })
  }
  return { ...reference, input: nothing, change: () => Effect.succeed(values) }
}
