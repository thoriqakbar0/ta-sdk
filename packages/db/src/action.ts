import type * as Domain from '@alchemy.run/domain'
import type { CurrentActor } from '@ta-sdk/core'
import * as Effect from 'effect/Effect'
import * as Schema from 'effect/Schema'
import {
  Conflict,
  InvalidChange,
  InvalidInput,
  InvalidRecord,
  MissingReference,
  NotUnique,
  StillReferenced,
  SumTooLarge,
  UnderItself,
} from './errors.ts'
import {
  type AnyField,
  type EditableKey,
  type Fields,
  isOwnLink,
  type Patch,
  type PublicRecord,
  type Selected,
} from './fields.ts'

export type ErrorClass = Domain.Command.Any['rejects'][number]

/** A failure made with `error` from `@ta-sdk/core`, or a tagged Effect error class. */
export type ActionError = ErrorClass | { readonly schema: ErrorClass }

/** What an action asks of its caller: fields of the model, new fields, or an Effect Schema. */
type InputShape = ReadonlyArray<PropertyKey> | Readonly<Record<string, AnyField>> | Schema.Top

type Handler<F extends Fields, Input, Result, Name extends string = string> = (
  record: PublicRecord<F, Name>,
  input: Input,
) => Result

/**
 * A named change to one record. It has either `set` or `run`.
 *
 * `set` holds the new values, the editable fields the caller supplies, or a
 * pure function that returns the new values. `run` returns the new values from
 * an Effect or a generator, and may fail with an error listed in `errors`.
 * `input` describes what the caller passes to either function.
 */
export interface Action<F extends Fields, Input = any> {
  readonly input?: InputShape
  readonly errors?: ReadonlyArray<ActionError>
  readonly set?: Patch<F> | ReadonlyArray<EditableKey<F>> | Handler<F, Input, Patch<F>>
  readonly run?: Handler<
    F,
    Input,
    Effect.Effect<Patch<F>, unknown, CurrentActor> | Generator<any, Patch<F>, any>
  >
}

export type Actions<F extends Fields> = Readonly<Record<string, Action<F>>>

/** Names an action for grants and registration. It gives no permission by itself. */
export interface ActionReference {
  readonly model: string
  /** The grant a caller needs, such as `ArchiveContact`. */
  readonly operation: string
}

/** What the caller passes for an `input`. */
type Sent<F extends Fields, I> = I extends Schema.Top
  ? I['Encoded']
  : I extends ReadonlyArray<infer K>
    ? Selected<F, K>
    : I extends Fields
      ? Selected<I, keyof I>
      : {}

/** What the handler receives for an `input`. Only an Effect Schema can differ from what was sent. */
type Received<F extends Fields, I> = I extends Schema.Top ? I['Type'] : Sent<F, I>

/**
 * Types each handler's `record` and `input` from the `input` beside it.
 * Results stay loose here, because a stricter shape makes TypeScript give up
 * on the literal types. `CheckedActions` checks them. Naming `Patch` beside
 * `object` allows nothing more, but keeps `'lead'` from widening to `string`.
 */
export type ActionHandlers<Name extends string, F extends Fields, Inputs> = {
  readonly [K in keyof Inputs]: {
    readonly input?: Inputs[K]
    readonly errors?: ReadonlyArray<ActionError>
    readonly set?: object | Handler<F, Received<F, Inputs[K]>, object | Patch<F>, Name>
    readonly run?: Handler<
      F,
      Received<F, Inputs[K]>,
      object | Effect.Effect<Patch<F>, any, any> | Generator<any, Patch<F>, any>,
      Name
    >
  }
}

/** Shown by the compiler in place of the value that is wrong. */
export type Mistake<Message extends string> = { readonly mistake: Message }

type KeyOf<T> = T extends unknown ? keyof T : never

type NoOthers<Given, Allowed extends PropertyKey> = {
  readonly [K in Exclude<KeyOf<Given>, Allowed>]: Mistake<`${K & string} is not allowed here`>
}

/** What else an action can fail with. Only a function can give values nobody checked before. */
export type ActionErrors<A> =
  | ListedErrors<A>
  | (A extends { readonly run: any } | { readonly set: (...args: any) => any } ? InvalidChange : never)

/** The failures an action lists in `errors`. */
type ListedErrors<A> = A extends { readonly errors: ReadonlyArray<infer C> }
  ? C extends (new (...args: any) => infer E) | { readonly schema: new (...args: any) => infer E }
    ? E
    : never
  : never

type Steps<R> = R extends Generator<infer Step, any, any> ? Step : R
type Changes<R> = R extends Generator<any, infer P, any> ? P : Effect.Success<R>
type Failure<Step> = Step extends Effect.Effect<any, infer E, any> ? E : never
type Needs<Step> = Step extends Effect.Effect<any, any, infer R> ? R : never

type CheckedValues<F extends Fields, P> = [Exclude<KeyOf<P>, keyof F>] extends [never]
  ? [P] extends [Patch<F>]
    ? unknown
    : Mistake<'this returns values the model does not allow'>
  : Mistake<`this returns ${Exclude<KeyOf<P>, keyof F> & string}, which the model lacks`>

type IsNever<T> = [T] extends [never] ? true : false

type CheckedRun<F extends Fields, A, R> =
  IsNever<Exclude<R, Effect.Effect<any, any, any> | Generator<any, any, any>>> extends false
    ? Mistake<'run must return an Effect or be a generator. Use `set` for plain values'>
    : IsNever<Exclude<Failure<Steps<R>>, ListedErrors<A>>> extends false
      ? Mistake<'run can fail with an error missing from `errors`'>
      : IsNever<Exclude<Needs<Steps<R>>, CurrentActor>> extends false
        ? Mistake<'run uses a service. Only CurrentActor is available'>
        : CheckedValues<F, Changes<R>>

/** Function results become a `Mistake` or nothing. A function type here would stop inference. */
type CheckedAction<F extends Fields, A> = A extends { readonly run: (...args: any) => infer R }
  ? { readonly run: CheckedRun<F, A, R> } & NoOthers<A, 'run' | 'input' | 'errors'>
  : A extends { readonly set: (...args: any) => infer P }
    ? { readonly set: CheckedValues<F, P> } & NoOthers<A, 'set' | 'input'>
    : A extends { readonly set: infer S }
      ? {
          readonly set: S extends ReadonlyArray<unknown>
            ? ReadonlyArray<EditableKey<F>>
            : Patch<F> & NoOthers<S, keyof F>
        } & NoOthers<A, 'set'>
      : Mistake<'an action needs `set` or `run`'>

/** Checks each action against the model, and its name against the names already taken. */
export type CheckedActions<F extends Fields, A, Taken extends PropertyKey> = {
  readonly [K in keyof A]: K extends Taken
    ? Mistake<`${K & string} already exists on this model`>
    : CheckedAction<F, A[K]>
}

/** What the caller of one action passes. Empty when the action needs nothing. */
export type ActionArguments<F extends Fields, A> = A extends { readonly input: infer I }
  ? [input: Sent<F, I>]
  : A extends { readonly set: ReadonlyArray<infer K> }
    ? [input: Selected<F, K>]
    : []

type Values = Readonly<Record<string, unknown>>

/** Where an action's new values come from. */
export type ActionChanges =
  | { readonly to: Values }
  | { readonly fromInput: ReadonlyArray<string> }
  | { readonly decidedBy: 'set' | 'run' }

/** An action checked against its model and ready to run. */
export interface PreparedAction extends ActionReference {
  readonly key: string
  readonly input: Schema.Codec<object, unknown>
  readonly errors: ReadonlyArray<ErrorClass>
  /** What the caller passes, as the author wrote it, for `inspect`. */
  readonly takes: Fields | Schema.Top
  readonly changes: ActionChanges
  /** The new values, decoded. Fails with a listed error, or when the model refuses the values. */
  readonly change: (record: object, input: object) => Effect.Effect<Values, unknown, CurrentActor>
}

/** An empty struct would accept any object, so this refuses every key. */
export const nothing: Schema.Codec<object> = Schema.Record(Schema.String, Schema.Never)

/** Refuses anything an input does not name, and reports every mistake at once. */
export const strict = { onExcessProperty: 'error', errors: 'all' } as const

/** The code callers match on. An error's identifier can differ from it. */
export const tagOf = (error: ErrorClass): string =>
  (error as unknown as { fields: { _tag: { schema: { literal: string } } } }).fields._tag.schema.literal

/** The SDK's own failures. An action may not reuse their tags for something else. */
export const ownErrors = [
  'AccessDenied',
  'NotFound',
  Conflict.name,
  InvalidChange.name,
  InvalidInput.name,
  InvalidRecord.name,
  MissingReference.name,
  NotUnique.name,
  StillReferenced.name,
  SumTooLarge.name,
  UnderItself.name,
]

const isPlainObject = (value: unknown): value is Record<string, unknown> => {
  if (typeof value !== 'object' || value === null) return false
  const prototype = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}

const struct = (entries: ReadonlyArray<readonly [string, AnyField]>) =>
  Schema.Struct(
    Object.fromEntries(
      entries.map(([key, { schema, settings }]) => [
        key,
        settings.optional ? Schema.optionalKey(schema) : schema,
      ]),
    ) as Record<string, Schema.Codec<unknown>>,
  )

/** The model's own fields that a list names. */
const selected = (at: string, fields: Fields, keys: ReadonlyArray<string>): Fields => {
  if (keys.length === 0) throw new TypeError(`${at} selects no fields.`)
  return Object.fromEntries(
    keys.map((key) => {
      const field = Object.hasOwn(fields, key) ? fields[key] : undefined
      if (!field) throw new TypeError(`${at} selects ${key}, which the model lacks.`)
      return [key, field]
    }),
  )
}

const inputOf = (at: string, fields: Fields, input: unknown): Fields | Schema.Top => {
  if (input === undefined) return {}
  if (Schema.isSchema(input)) return input
  if (Array.isArray(input)) return selected(at, fields, input)
  if (!isPlainObject(input) || Object.keys(input).length === 0) {
    throw new TypeError(`${at} has an empty \`input\`. Leave it out, or list fields.`)
  }
  for (const [key, field] of Object.entries(input as Fields)) {
    if (field.settings.default !== undefined) {
      throw new TypeError(`${at} gives input ${key} a default, which would be ignored.`)
    }
    if (isOwnLink(field)) {
      throw new TypeError(
        `${at} cannot use belongsTo(itself) as input ${key}. ` +
          "Name the model's own field, as in input: ['parentId'].",
      )
    }
  }
  return input as Fields
}

const inputSchema = (takes: Fields | Schema.Top): Schema.Codec<object, unknown> => {
  if (Schema.isSchema(takes)) return takes as Schema.Codec<object, unknown>
  const entries = Object.entries(takes)
  return entries.length === 0 ? nothing : struct(entries)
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
  if (!isPlainObject(action)) throw new TypeError(`${at} must be an object with \`set\` or \`run\`.`)
  const { set, run, input, errors: listed = [] } = action as Action<any>
  const errors = listed.map((error) => (Schema.isSchema(error) ? error : error.schema))
  if ((set === undefined) === (run === undefined)) {
    throw new TypeError(`${at} needs \`set\` or \`run\`, and not both.`)
  }
  // A property nobody reads could be a rule the author believes is enforced.
  const allowed = run ? ['run', 'input', 'errors'] : typeof set === 'function' ? ['set', 'input'] : ['set']
  const unknown = Object.keys(action).filter((property) => !allowed.includes(property))
  if (unknown.length > 0) {
    throw new TypeError(`${at} cannot use ${unknown.join(', ')} here. It takes ${allowed.join(', ')}.`)
  }
  const operation = `${key.charAt(0).toUpperCase()}${key.slice(1)}${model}`
  const reference = { model, operation, key, errors }

  if (typeof set === 'function' || run !== undefined) {
    const tags = errors.map(tagOf)
    const taken = tags.find((tag, index) => ownErrors.includes(tag) || tags.indexOf(tag) !== index)
    if (taken) throw new TypeError(`${at} lists ${taken}, which already means something else.`)

    const decodePatch = (values: unknown) => {
      if (!isPlainObject(values)) {
        throw new TypeError(`${at} must give the new values as a plain object.`)
      }
      // An optional input passed straight on is `undefined` when the caller left it out.
      const given = Object.entries(values).filter(([, value]) => value !== undefined)
      return Schema.decodeUnknownEffect(patch, strict)(Object.fromEntries(given)).pipe(
        // The refused values may be private, so only the action is named.
        Effect.mapError(
          () => new InvalidChange({ model, action: key }),
        ),
      )
    }
    const handle = (record: object, given: object): Effect.Effect<unknown, unknown, CurrentActor> => {
      if (!run) return Effect.succeed((set as Function)(record, given))
      const result = run(record as never, given)
      if (!Effect.isEffect(result) && typeof result?.next !== 'function') {
        throw new TypeError(`${at} must return an Effect from \`run\`, or be a generator.`)
      }
      const effect = Effect.isEffect(result) ? result : Effect.gen(() => result as never)
      return Effect.catch(effect as Effect.Effect<unknown, unknown, CurrentActor>, (error) =>
        errors.some((declared) => error instanceof declared)
          ? Effect.fail(error)
          : Effect.die(
              new TypeError(`${at} failed with an error its \`errors\` does not list. Add it there.`, {
                cause: error,
              }),
            ),
      )
    }
    const takes = inputOf(at, fields, input)
    return {
      ...reference,
      takes,
      input: inputSchema(takes),
      changes: { decidedBy: run ? 'run' : 'set' },
      change: (record, given) =>
        // A full copy, so a handler that changes a `Date` in it cannot change the stored state.
        Effect.suspend(() => handle(structuredClone(record), given)).pipe(Effect.flatMap(decodePatch)),
    }
  }

  if (Array.isArray(set)) {
    const takes = selected(at, fields, set)
    const closed = set.find((field) => fields[field]?.settings.access !== 'editable')
    if (closed) throw new TypeError(`${at} selects ${closed}, which callers may not set. Make it editable.`)
    return {
      ...reference,
      takes,
      input: inputSchema(takes),
      changes: { fromInput: set },
      change: (_, given) => Effect.succeed(given as Values),
    }
  }

  if (!isPlainObject(set) || Object.keys(set).length === 0) {
    throw new TypeError(`${at} needs new values, a list of fields or a function in \`set\`.`)
  }
  let values: Values
  try {
    values = Schema.decodeUnknownSync(patch, strict)(structuredClone(set))
  } catch (cause) {
    throw new TypeError(`${at} sets values ${model} does not allow: ${String(cause)}`, { cause })
  }
  return {
    ...reference,
    takes: {},
    input: nothing,
    changes: { to: values },
    change: () => Effect.succeed(values),
  }
}
