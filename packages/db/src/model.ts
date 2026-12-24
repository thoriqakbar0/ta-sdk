import { type AccessDenied, NotFound } from '@ta-sdk/core'
import * as Context from 'effect/Context'
import * as Effect from 'effect/Effect'
import * as Exit from 'effect/Exit'
import * as Option from 'effect/Option'
import * as Schema from 'effect/Schema'
import * as Stream from 'effect/Stream'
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
import {
  type Conflict,
  type InvalidInput,
  invalidInput,
  type MissingReference,
  type NotUnique,
  type StillReferenced,
} from './errors.ts'
import {
  type Changes,
  type CreateInput,
  type Fields,
  type IdOf,
  isIdOf,
  type PublicRecord,
  type Stored,
  stored,
} from './fields.ts'
import { maxPage, type Page, PageRequest } from './page.ts'
import type { Filter, Order } from './query.ts'

/** Runs a named operation through the app's Domain Api, so every call is checked for access. */
export class Operations extends Context.Service<
  Operations,
  { readonly call: (operation: string, input: unknown) => Effect.Effect<any, any> }
>()('@ta-sdk/db/Operations') {}

type WriteError = AccessDenied | InvalidInput | NotFound | Conflict

/** What a caller reads, with the model's actions as methods. */
export type ModelRecord<Name extends string, F extends Fields, A = {}> = PublicRecord<F, Name> & {
  /** Runs on the revision this record was read at. Returns the changed record. */
  readonly [K in keyof A]: (...input: ActionArguments<F, A[K]>) => UpdateResult<
    Name,
    F,
    A,
    ActionErrors<A[K]>
  >
}

type UpdateResult<Name extends string, F extends Fields, A, E = never> = Effect.Effect<
  ModelRecord<Name, F, A>,
  WriteError | NotUnique | MissingReference | E,
  Operations
>
/** A record as the caller last read it. */
type Read<Name extends string> = Version & { readonly id: IdOf<Name> }

type DeleteResult = Effect.Effect<void, WriteError | StillReferenced, Operations>

/**
 * Reads many records in the caller's scope. All of it needs the one grant
 * `List<Model>`. `where` and `orderBy` return a new query, so a query can be
 * kept and reused. Nothing runs until one of the others is yielded, or its stream is run.
 */
interface Reads<Name extends string, F extends Fields, A, Invalid> {
  /** Keeps records that meet every condition. A second `where` narrows further. */
  readonly where: (filter: Filter<Name, F>) => Query<Name, F, A>
  /** Sorts by the fields named, first one first. A second `orderBy` only sorts what is still equal. */
  readonly orderBy: (order: Order<F>) => Query<Name, F, A>
  /** At most 1000 records, oldest first unless `orderBy` says otherwise. */
  readonly list: () => Effect.Effect<
    ReadonlyArray<ModelRecord<Name, F, A>>,
    AccessDenied | Invalid,
    Operations
  >
  /**
   * Reads one page, in the same order as `list`. Pass its `nextCursor` as
   * `after` for the next one, or ask for a numbered `page`.
   */
  readonly paginate: (
    request?: PageRequest,
  ) => Effect.Effect<Page<ModelRecord<Name, F, A>>, AccessDenied | InvalidInput, Operations>
  /** Every record that matches, read in batches of 250 as you take them. Access is checked on each. */
  readonly stream: () => Stream.Stream<ModelRecord<Name, F, A>, AccessDenied | Invalid, Operations>
  /** The record `list` would give first. Fails with `NotFound` when there is none. */
  readonly first: () => Effect.Effect<
    ModelRecord<Name, F, A>,
    AccessDenied | NotFound | Invalid,
    Operations
  >
  /** How many records match, also past what `list` returns. */
  readonly count: () => Effect.Effect<number, AccessDenied | Invalid, Operations>
  readonly exists: () => Effect.Effect<boolean, AccessDenied | Invalid, Operations>
}

/** Records chosen with `where` or sorted with `orderBy`, not read yet. */
export interface Query<Name extends string, F extends Fields, A = {}>
  extends Reads<Name, F, A, InvalidInput> {}

interface ModelMembers<Name extends string, F extends Fields, A> extends Reads<Name, F, A, never> {
  readonly fields: F
  readonly definition: Definition
  /** Creates a record in the caller's scope. Needs the grant `Create<Model>`. */
  readonly create: (
    input: CreateInput<F>,
  ) => Effect.Effect<ModelRecord<Name, F, A>, AccessDenied | InvalidInput | NotUnique | MissingReference, Operations>
  /**
   * Changes the fields given and leaves the rest. Pass the record you read, or
   * its ID with the revision you read. Fails with `Conflict` when the record
   * has changed since. Needs the grant `Update<Model>`.
   */
  readonly update: {
    (record: Read<Name>, changes: Changes<F>): UpdateResult<Name, F, A>
    (id: IdOf<Name>, changes: Changes<F>, expected: Pick<Version, 'revision'>): UpdateResult<Name, F, A>
  }
  /**
   * Deletes a record permanently. Takes the same record or ID and revision as
   * `update`. Fails with `StillReferenced` while other records point to it. The
   * event log keeps its past values. Needs the grant `Delete<Model>`.
   */
  readonly delete: {
    (record: Read<Name>): DeleteResult
    (id: IdOf<Name>, expected: Pick<Version, 'revision'>): DeleteResult
  }
  /** Finds one record in the caller's scope. Needs the grant `Find<Model>`. */
  readonly find: (
    id: IdOf<Name>,
  ) => Effect.Effect<ModelRecord<Name, F, A>, AccessDenied | NotFound, Operations>
  /**
   * Tells whether text, such as part of a URL, is one of this model's IDs. It
   * does not look the record up.
   */
  readonly isId: (value: unknown) => value is IdOf<Name>
  /**
   * Adds named changes that callers run on a record, as in `contact.archive()`.
   * Each needs its own grant, such as `ArchiveContact`. Call it again to add more.
   */
  readonly actions: <
    const Inputs extends Readonly<Record<string, unknown>>,
    const Added extends CheckedActions<F, Added, keyof F | keyof A | Reserved>,
  >(
    added: ActionHandlers<Name, F, Inputs> & Added,
  ) => Model<Name, F, A & Added>
}

type Reserved = (typeof systemFields)[number] | keyof ModelMembers<any, any, any>

export type Model<Name extends string, F extends Fields, A = {}> = ModelMembers<Name, F, A> & {
  readonly [K in keyof A]: ActionReference
}

/** Any model, whatever its fields and actions. */
export type AnyModel = Pick<Model<string, Fields>, 'definition'>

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

/** What a query has collected so far, already checked. */
interface Selection {
  readonly where: ReadonlyArray<unknown>
  readonly orderBy: ReadonlyArray<unknown>
}

const build = <Name extends string, F extends Fields, A>(
  name: Name,
  fields: F,
  actions: Actions<F>,
): Model<Name, F, A> => {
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
  const withMethods = (data: object): ModelRecord<Name, F, A> =>
    Object.assign(Object.create(methods), data)

  const decodeFilter = Schema.decodeUnknownExit(definition.query.where, strict)
  const decodePage = Schema.decodeUnknownEffect(PageRequest, strict)
  const decodeOrder = Schema.decodeUnknownExit(definition.query.orderBy, strict)
  const reads = (chosen: Effect.Effect<Selection, any>): Reads<Name, F, A, any> => {
    const run = (read: 'all' | 'first' | 'count' | 'page', page: PageRequest = {}) =>
      Effect.flatMap(chosen, (query) => call(`List${name}`, { read, ...query, page }))
    const readPage = (request: PageRequest) =>
      Effect.map(run('page', request), (page: Page<object>) => ({
        ...page,
        items: page.items.map(withMethods),
      }))
    const add = (added: Exit.Exit<object, Schema.SchemaError>) =>
      reads(
        Effect.zipWith(chosen, checked(added), ({ where, orderBy }, more: Partial<Selection>) => ({
          where: [...where, ...(more.where ?? [])],
          orderBy: [...orderBy, ...(more.orderBy ?? [])],
        })),
      )
    return {
      // Checked and copied here, so later changes to the caller's object do not count.
      where: (filter) =>
        add(
          Exit.map(decodeFilter(filter), (valid) => ({
            where: Object.entries(structuredClone(valid)),
          })),
        ),
      orderBy: (order) => {
        // Checking puts the fields in the model's order, but the caller's order decides.
        const asked = Object.keys(order)
        const inOrder = (valid: Readonly<Record<string, unknown>>) => ({
          orderBy: asked.map((key) => [key, valid[key]]),
        })
        return add(Exit.map(decodeOrder(order), inOrder))
      },
      list: () =>
        Effect.map(run('all'), (records: ReadonlyArray<object>) => records.map(withMethods)),
      paginate: (request = {}) => Effect.flatMap(checked(decodePage(request)), readPage),
      stream: () =>
        Stream.paginate({}, (request: PageRequest) =>
          Effect.map(readPage({ ...request, limit: maxPage }), ({ items, nextCursor }) => [
            items,
            Option.map(Option.fromNullOr(nextCursor), (after) => ({ after })),
          ]),
        ),
      first: () =>
        Effect.flatMap(run('first'), ([record]: ReadonlyArray<object>) =>
          record ? Effect.succeed(withMethods(record)) : Effect.fail(new NotFound({ model: name })),
        ),
      count: () => run('count'),
      exists: () => Effect.map(run('first'), (records: ReadonlyArray<object>) => records.length > 0),
    }
  }

  const members: ModelMembers<Name, F, A> = {
    ...reads(Effect.succeed({ where: [], orderBy: [] })),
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
    isId: (value): value is IdOf<Name> =>
      typeof value === 'string' && isIdOf(definition.prefix).test(value),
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
  const result = { ...members, ...references } as Model<Name, F, A>
  return result
}

/**
 * Declares a model. The name sets its table, ID prefix and operation names.
 *
 * @experimental
 */
export const model = <const Name extends string, const F extends Fields>(
  name: Name,
  fields: F,
): Model<Name, Stored<F>> => build(name, stored(name, fields), {})
