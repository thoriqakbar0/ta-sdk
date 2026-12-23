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
  /** What was wrong with this call, such as the field and the rule it broke. */
  readonly detail?: string
  /** What the caller can do about it. */
  readonly next?: string
}

const generic: PublicError = Object.freeze({ message: 'Something went wrong.' })

interface PublicForm<E> {
  readonly message: string
  readonly next?: string
  /** Use only facts the caller may know, because this reads the failure's fields. */
  readonly detail?: (failure: E) => string | undefined
  /** Other words for a case the usual ones do not fit. `undefined` keeps the usual ones. */
  readonly instead?: (failure: E) => { readonly message: string; readonly next?: string } | undefined
}

/** Keyed by class prototype, so a value that only looks like a failure gets the generic view. */
const publicForms = new WeakMap<object, PublicForm<any>>()

type ErrorClass<E = any> = abstract new (...args: any) => E

/**
 * Lets callers see a tagged error class that `error` did not make. Its tag is
 * the code. Fields stay hidden, except what `detail` returns.
 *
 * @experimental
 */
export const disclose = <E extends { readonly _tag: string }>(
  failure: ErrorClass<E>,
  form: PublicForm<E>,
): void => {
  if ([form.message, form.next].some((words) => words?.trim() === '')) {
    throw new TypeError(`${failure.name} has an empty public message or next step.`)
  }
  publicForms.set(failure.prototype, Object.freeze({ ...form }))
}

/**
 * The message callers may see for a class of failure. `undefined` when it is private.
 *
 * @experimental
 */
export const publicMessageOf = (failure: ErrorClass): string | undefined =>
  publicForms.get(failure.prototype)?.message

/**
 * Declares a business failure. `publicError` shows its code and message only
 * when it has a message, and never its fields. `next` tells the caller what to
 * do about it. Declare each code once and share
 * it, because a command tells failures apart by their code. Values that do not fit the
 * fields are a defect.
 *
 * @experimental
 */
export const error = <const Code extends string, const F extends OwnFields = {}>(
  code: Code,
  options:
    | string
    | { readonly message?: string; readonly next?: string; readonly fields?: F } = {},
): DeclaredError<Code, F> => {
  const { message, next, fields = {} as F } =
    typeof options === 'string' ? { message: options, next: undefined } : options
  if (Object.hasOwn(fields, '_tag')) throw new TypeError(`${code} may not have a field named _tag.`)
  if (message?.trim() === '') {
    throw new TypeError(`${code} has an empty message. Leave it out to keep the failure private.`)
  }
  if (message === undefined && next !== undefined) {
    throw new TypeError(`${code} has a next step but no message, so no caller would see it.`)
  }
  const schema = Domain.Rejection(code, fields)
  if (message !== undefined) {
    disclose(schema as ErrorClass, { message, ...(next === undefined ? {} : { next }) })
  }
  const fail = (values?: any) => Effect.suspend(() => Effect.fail(new schema(values as never)))
  return Object.assign(fail, { schema }) as DeclaredError<Code, F>
}

/**
 * The view of any failure that is safe to send to an authorized caller. An
 * undeclared failure, or one without a public message, gives a generic view.
 *
 * @experimental
 */
export const publicError = (failure: unknown): PublicError => {
  const form = publicForms.get(Object.getPrototypeOf(Object(failure)))
  if (!form) return generic
  const { message, next } = form.instead?.(failure) ?? form
  const detail = form.detail?.(failure)
  return {
    code: (failure as { readonly _tag: string })._tag,
    message,
    ...(detail ? { detail } : {}),
    ...(next === undefined ? {} : { next }),
  }
}
