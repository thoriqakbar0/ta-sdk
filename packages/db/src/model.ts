import type { AccessDenied, NotFound } from '@ta-sdk/core'
import * as Context from 'effect/Context'
import * as Effect from 'effect/Effect'
import * as Schema from 'effect/Schema'
import {
  type ActionArguments,
  type ActionErrors,
  type ActionHandlers,
  type ActionReference,
  type Actions,
  type CheckedActions,
  type PreparedAction,
  strict,
} from './action.ts'
import { define, type Definition, systemFields, Version } from './definition.ts'
import { type Conflict, type InvalidInput, invalidInput, type NotUnique } from './errors.ts'
import type { Changes, CreateInput, Fields, PublicRecord } from './fields.ts'

/** Runs a named operation through the app's Domain Api, so every call is checked for access. */
export class Operations extends Context.Service<
  Operations,
  { readonly call: (operation: string, input: unknown) => Effect.Effect<any, any> }
>()('@ta-sdk/db/Operations') {}

type WriteError = AccessDenied | InvalidInput | NotFound | Conflict

/** What a caller reads, with the model's actions as methods. */
export type ModelRecord<F extends Fields, A = {}> = PublicRecord<F> & {
  /** Runs on the revision this record was read at. Returns the changed record. */
  readonly [K in keyof A]: (...input: ActionArguments<F, A[K]>) => UpdateResult<
    F,
    A,
    ActionErrors<A[K]>
  >
}

type UpdateResult<F extends Fields, A, E = never> = Effect.Effect<
  ModelRecord<F, A>,
  WriteError | NotUnique | E,
  Operations
>
type DeleteResult = Effect.Effect<void, WriteError, Operations>

interface ModelMembers<F extends Fields, A> {
  readonly fields: F
  readonly definition: Definition
  /** Creates a record in the caller's scope. Needs the grant `Create<Model>`. */
  readonly create: (
    input: CreateInput<F>,
  ) => Effect.Effect<ModelRecord<F, A>, AccessDenied | InvalidInput | NotUnique, Operations>
  /**
   * Changes the fields given and leaves the rest. Pass the record you read, or
   * its ID with the revision you read. Fails with `Conflict` when the record
   * has changed since. Needs the grant `Update<Model>`.
   */
  readonly update: {
    (record: Version, changes: Changes<F>): UpdateResult<F, A>
    (id: string, changes: Changes<F>, expected: Pick<Version, 'revision'>): UpdateResult<F, A>
  }
  /**
   * Deletes a record permanently. Takes the same record or ID and revision as
   * `update`. The event log keeps its past values. Needs the grant `Delete<Model>`.
   */
  readonly delete: {
    (record: Version): DeleteResult
    (id: string, expected: Pick<Version, 'revision'>): DeleteResult
  }
  /** Finds one record in the caller's scope. Needs the grant `Find<Model>`. */
  readonly find: (
    id: string,
  ) => Effect.Effect<ModelRecord<F, A>, AccessDenied | NotFound, Operations>
  /** Lists the caller's records, oldest first. Needs the grant `List<Model>`. */
  readonly list: () => Effect.Effect<ReadonlyArray<ModelRecord<F, A>>, AccessDenied, Operations>
  /**
   * Adds named changes that callers run on a record, as in `contact.archive()`.
   * Each needs its own grant, such as `ArchiveContact`. Call it again to add more.
   */
  readonly actions: <
    const Inputs extends Readonly<Record<string, unknown>>,
    const Added extends CheckedActions<F, Added, keyof F | keyof A | Reserved>,
  >(
    added: ActionHandlers<F, Inputs> & Added,
  ) => Model<F, A & Added>
}

type Reserved = (typeof systemFields)[number] | keyof ModelMembers<any, any>

export type Model<F extends Fields, A = {}> = ModelMembers<F, A> & {
  readonly [K in keyof A]: ActionReference
}

/** Any model, whatever its fields and actions. */
export type AnyModel = Pick<Model<Fields>, 'definition'>

/** Suffix algorithm is open in SPEC 03.2. */
const newId = (prefix: string) => `${prefix}_${crypto.randomUUID().replaceAll('-', '')}`

/** Names JavaScript itself calls on values, so a method there would run by surprise. */
const calledByJavaScript = ['then', 'toJSON']

const call = (operation: string, input: unknown) =>
  Effect.flatMap(Operations, (operations) => operations.call(operation, input))

/** Checks an action's input, runs it on one version of a record, and gives the changed data. */
export const runAction = ({ model, operation, input }: PreparedAction) => {
  const decodeInput = Schema.decodeUnknownEffect(input, strict)
  return (version: Version, given: unknown = {}): Effect.Effect<object, any, Operations> =>
    decodeInput(given).pipe(
      Effect.mapError((error) => invalidInput(model, error)),
      Effect.flatMap((valid) => call(operation, { ...version, input: valid })),
      Effect.map((receipt) => receipt.reply),
    )
}

const build = <F extends Fields, A>(name: string, fields: F, actions: Actions<F>): Model<F, A> => {
  const definition = define(name, fields, actions)
  const checked = <T>(result: Effect.Effect<T, Schema.SchemaError>) =>
    Effect.mapError(result, (error) => invalidInput(name, error))
  const decode = Schema.decodeUnknownEffect(definition.input, strict)
  const decodeChanges = Schema.decodeUnknownEffect(definition.changes, strict)
  /** A record carries more than its version, so the rest is dropped here. */
  const decodeVersion = (target: string | Version, expected?: Pick<Version, 'revision'>) =>
    checked(
      Schema.decodeUnknownEffect(Version)(
        typeof target === 'string' ? { id: target, revision: expected?.revision } : target,
      ),
    )

  // Methods sit on the prototype, so a record still compares, spreads and prints as plain data.
  const methods = Object.defineProperties(
    {},
    Object.fromEntries(
      definition.actions.map((action) => {
        const run = runAction(action)
        return [
          action.key,
          {
            get(this: Version) {
              const { id, revision } = this
              return (given?: unknown) => Effect.map(run({ id, revision }, given), withMethods)
            },
          },
        ]
      }),
    ),
  )
  const withMethods = (data: object): ModelRecord<F, A> =>
    Object.assign(Object.create(methods), data)

  const members: ModelMembers<F, A> = {
    fields,
    definition,
    create: (input) =>
      checked(decode(input)).pipe(
        Effect.flatMap((valid) =>
          call(`Create${name}`, { id: newId(definition.prefix), fields: valid }),
        ),
        Effect.map((receipt) => withMethods(receipt.reply)),
      ),
    update: (target: string | Version, input: Changes<F>, expected?: Pick<Version, 'revision'>) =>
      Effect.gen(function* () {
        const version = yield* decodeVersion(target, expected)
        const changes = yield* checked(decodeChanges(input))
        return withMethods((yield* call(`Update${name}`, { ...version, changes })).reply)
      }),
    delete: (target: string | Version, expected?: Pick<Version, 'revision'>) =>
      decodeVersion(target, expected).pipe(
        Effect.flatMap((version) => call(`Delete${name}`, version)),
        Effect.asVoid,
      ),
    find: (id) => Effect.map(call(`Find${name}`, { id }), withMethods),
    list: () =>
      Effect.map(call(`List${name}`, {}), (records: ReadonlyArray<object>) =>
        records.map(withMethods),
      ),
    actions: (added) => {
      for (const key of Object.keys(added)) {
        const taken =
          key in result || key in fields || systemFields.some((field) => field === key)
        if (taken || calledByJavaScript.includes(key)) {
          throw new TypeError(`${name}.${key} already means something else. Rename the action.`)
        }
      }
      return build(name, fields, { ...actions, ...(added as unknown as Actions<F>) })
    },
  }
  const references = Object.fromEntries(
    definition.actions.map(({ key, model, operation }) => [key, Object.freeze({ model, operation })]),
  )
  const result = { ...members, ...references } as Model<F, A>
  return result
}

/**
 * Declares a model. The name sets its table, ID prefix and operation names.
 *
 * @experimental
 */
export const model = <const F extends Fields>(name: string, fields: F): Model<F> =>
  build(name, fields, {})
