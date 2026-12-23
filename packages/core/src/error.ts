import * as Domain from '@alchemy.run/domain'
import * as Effect from 'effect/Effect'
import type * as Schema from 'effect/Schema'

type Fields = Schema.Struct.Fields

/** `_tag` holds the code, so a field may not replace it. */
type OwnFields = Fields & { readonly _tag?: never }

type Values<F extends Fields> = Schema.Struct<F>['~type.make.in']

/** Nothing without fields, and optional when every field is. */
type Arguments<F extends Fields> = keyof F extends never
  ? []
  : {} extends Values<F>
    ? [values?: Values<F>]
    : [values: Values<F>]

/**
 * A declared business failure. Call it to fail: `yield* DealNotOpen()`.
 *
 * @experimental
 */
export interface DeclaredError<Code extends string, F extends Fields = {}> {
  (...values: Arguments<F>): Effect.Effect<never, InstanceType<DeclaredError<Code, F>['schema']>>
  /** The failure's class, for a Domain command's `rejects`. */
  readonly schema: ReturnType<typeof Domain.Rejection<Code, F>>
}

/** What a caller may see. There is no `code` unless the failure has a public message. */
export interface PublicError {
  readonly code?: string
  readonly message: string
}

const generic: PublicError = Object.freeze({ message: 'Something went wrong.' })

/** Keyed by class prototype, so a value that only looks like a failure gets the generic view. */
const publicErrors = new WeakMap<object, PublicError>()

/**
 * Declares a business failure. `publicError` shows its code and message only
 * when it has a message, and never its fields. Declare each code once and share
 * it, because a command tells failures apart by their code. Values that do not fit the
 * fields are a defect.
 *
 * @experimental
 */
export const error = <const Code extends string, const F extends OwnFields = {}>(
  code: Code,
  options: string | { readonly message?: string; readonly fields?: F } = {},
): DeclaredError<Code, F> => {
  const { message, fields = {} as F } = typeof options === 'string' ? { message: options } : options
  if (Object.hasOwn(fields, '_tag')) throw new TypeError(`${code} may not have a field named _tag.`)
  if (message?.trim() === '') {
    throw new TypeError(`${code} has an empty message. Leave it out to keep the failure private.`)
  }
  const schema = Domain.Rejection(code, fields)
  if (message !== undefined) publicErrors.set(schema.prototype, Object.freeze({ code, message }))
  const fail = (values?: any) => Effect.suspend(() => Effect.fail(new schema(values as never)))
  return Object.assign(fail, { schema }) as DeclaredError<Code, F>
}

/**
 * The view of any failure that is safe to send to an authorized caller. An
 * undeclared failure, or one without a public message, gives a generic view.
 *
 * @experimental
 */
export const publicError = (failure: unknown): PublicError =>
  publicErrors.get(Object.getPrototypeOf(Object(failure))) ?? generic
