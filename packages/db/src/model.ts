import { type AccessDenied, NotFound } from '@ta-sdk/core'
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
  type Mistake,
  type PreparedAction,
  strict,
} from './action.ts'
import type { Asked, CheckedAggregate, OnlyKnown, Results } from './aggregate.ts'
import { define, type Definition, maxList, type ModelOptions, type systemFields, Version } from './definition.ts'
import {
  type Conflict,
  InvalidInput,
  type InvalidRecord,
  invalidInput,
  type MissingReference,
  type NotUnique,
  type StillReferenced,
  type SumTooLarge,
  type UnderItself,
} from './errors.ts'
import {
  type Changes,
  type CreateInput,
  type Field,
  type Fields,
  type IdOf,
  isIdOf,
  type OwnLink,
  type PublicRecord,
  type Stored,
  stored,
} from './fields.ts'
import { Operations } from './operations.ts'
import { defaultPage, maxPage, type Page, PageRequest } from './page.ts'
import type { Filter, Order } from './query.ts'
import {
  type AnyRelated,
  attach,
  Changed,
  type CheckedLoads,
  type LinkTo,
  type Loaded,
  maxLoaded,
  prepareLoad,
  type Related,
  recordsWith,
  type Source,
  source,
  sourceOf,
} from './related.ts'

type WriteError = AccessDenied | InvalidInput | NotFound | Conflict | InvalidRecord

/**
 * What a caller reads, with the model's actions as methods. `Own` is what the model itself
 * adds, such as the `deletedAt` of a recoverable one.
 */
export type ModelRecord<Name extends string, F extends Fields, A = {}, Own = {}> = PublicRecord<F, Name> &
  Own & {
    /** Runs on the revision this record was read at. Returns the changed record. */
    readonly [K in keyof A]: (...input: ActionArguments<F, A[K]>) => UpdateResult<
      Name,
      F,
      A,
      Own,
      ActionErrors<A[K]>
    >
  }

/** Only a record that points to its own model can end up under itself. */
type LoopError<Name extends string, F extends Fields> = [OwnLink<Name, F>] extends [never] ? never : UnderItself

type UpdateResult<Name extends string, F extends Fields, A, Own, E = never> = Effect.Effect<
  ModelRecord<Name, F, A, Own>,
  WriteError | NotUnique | MissingReference | LoopError<Name, F> | E,
  Operations
>
/** A record as the caller last read it. */
type Read<Name extends string> = Version & { readonly id: IdOf<Name> }

type DeleteResult<E = StillReferenced> = Effect.Effect<void, WriteError | E, Operations>

/**
 * Reads many records in the caller's scope. All of it needs the grant `List<Model>`.
 * Whatever gives records fails with `InvalidRecord` when one of them does not fit its model.
 * Only `within` on a link to another model also needs the `List` grant of that model.
 * `where` and `orderBy` return a new query, so a query can be
 * kept and reused. Nothing runs until one of the others is yielded, or its stream is run.
 */
interface Reads<Name extends string, F extends Fields, A, Invalid, L, By, Whole, Own>
  extends Related<Name, F, ModelRecord<Name, F, A, Own> & L, By, Whole> {
  /** Keeps records that meet every condition. A second `where` narrows further. */
  readonly where: (filter: Filter<Name, F>) => Query<Name, F, A, L, By, boolean, Own>
  /** Sorts by the fields named, first one first. A second `orderBy` only sorts what is still equal. */
  readonly orderBy: (order: Order<F>) => Query<Name, F, A, L, By, Whole, Own>
  /**
   * Loads related records with each record, under the names you give. A name such as
   * `company` that is a link of this model loads the one record it points to. Any other
   * name loads a page of the records that link to this one. Pass a model, or a query to
   * choose, sort or load further. Needs the grant `List<Model>` of each model loaded.
   */
  readonly with: <const W extends Readonly<Record<string, AnyRelated>>>(
    related: W & CheckedLoads<Name, F, keyof F | keyof A | keyof L | keyof Own | SystemField, W>,
    options?: LoadOptions,
  ) => Query<Name, F, A, L & Loaded<F, W>, By, Whole, Own>
  /** Says which link another model's `with` follows, when this one links to it more than once. */
  readonly by: <Key extends LinkTo<F, string>>(link: Key) => Query<Name, F, A, L, Key, Whole, Own>
  /** At most 1000 records, oldest first unless `orderBy` says otherwise. */
  readonly list: () => Effect.Effect<
    ReadonlyArray<ModelRecord<Name, F, A, Own> & L>,
    AccessDenied | InvalidRecord | Invalid,
    Operations
  >
  /**
   * Reads one page, in the same order as `list`. Pass its `nextCursor` as
   * `after` for the next one, or ask for a numbered `page`.
   */
  readonly paginate: (
    request?: PageRequest,
  ) => Effect.Effect<
    Page<ModelRecord<Name, F, A, Own> & L>,
    AccessDenied | InvalidRecord | InvalidInput,
    Operations
  >
  /** Every record that matches, read in batches of 250 as you take them. Access is checked on each. */
  readonly stream: () => Stream.Stream<
    ModelRecord<Name, F, A, Own> & L,
    AccessDenied | InvalidRecord | Invalid,
    Operations
  >
  /** The record `list` would give first. Fails with `NotFound` when there is none. */
  readonly first: () => Effect.Effect<
    ModelRecord<Name, F, A, Own> & L,
    AccessDenied | NotFound | InvalidRecord | Invalid,
    Operations
  >
  /** How many records match, also past what `list` returns. */
  readonly count: () => Effect.Effect<number, AccessDenied | Invalid, Operations>
  readonly exists: () => Effect.Effect<boolean, AccessDenied | Invalid, Operations>
  /**
   * Calculates numbers from every record that matches, also past what `list` returns, and gives
   * each under the name you choose. Takes 1 to 40 of `count`, `sum`, `avg`, `min` and `max`, each
   * with a `where` of its own if it needs one. It is one read, so they all see the same records.
   * `within` in any `where` needs the same extra grant as in the query itself.
   */
  readonly aggregate: <const G extends Readonly<Record<string, Asked<Name, F>>>>(
    asked: G & OnlyKnown<Name, F, G>,
  ) => Effect.Effect<Results<F, G>, AccessDenied | InvalidInput | SumTooLarge, Operations>
}

/** Records chosen with `where` or sorted with `orderBy`, not read yet. */
export interface Query<
  Name extends string,
  F extends Fields,
  A = {},
  L = {},
  By = unknown,
  Whole = boolean,
  Own = {},
> extends Reads<Name, F, A, InvalidInput, L, By, Whole, Own> {
  /** Finds one record that the query holds. Needs the same grant as the rest of the query. */
  readonly find: (
    id: IdOf<Name>,
  ) => Effect.Effect<
    ModelRecord<Name, F, A, Own> & L,
    AccessDenied | NotFound | InvalidRecord | InvalidInput,
    Operations
  >
}

type SystemField = (typeof systemFields)[number]

interface LoadOptions {
  /** 1 to 50 records of each to-many relationship per record. 5 when left out. */
  readonly limit?: number
}

/** What `.recoverable()` adds to every record that is not deleted. */
type OwnOf<R> = R extends true ? { readonly deletedAt: null } : {}

/** The fields of a deleted record. */
type Deleted<F extends Fields> = F & {
  readonly deletedAt: Field<Date, false, false, 'readonly', 'ordered'>
}

type KeptField<F extends Fields> = {
  [K in keyof F]: true extends F[K]['~types']['keepsDeleted']
    ? // Fields only known as `Fields` may be either, so they are not refused here.
      false extends F[K]['~types']['keepsDeleted'] ? never : K
    : never
}[keyof F]

/** The names `.recoverable()` needs for itself, among those the model already has. */
type Clash<F, A> = Extract<keyof F, 'deletedAt'> | Extract<keyof A, 'deletedAt' | keyof Recovery<any, any, any>>

/** What only a model with `.recoverable()` has. */
interface Recovery<Name extends string, F extends Fields, A> {
  /**
   * The deleted records in the caller's scope, read like any others. They have no actions.
   * All of it needs the grant `Restore<Model>`, because it is there for whoever may restore.
   * Only `within` on a link to another model also needs the `List` grant of that model.
   */
  readonly deleted: Query<Name, Deleted<F>, {}, {}, unknown, false>
  /**
   * Brings back a deleted record. Takes the same record or ID and revision as `update`.
   * Fails with `NotUnique` when another record took a unique value meanwhile, and with
   * `NotFound` when the record is not deleted. Needs the grant `Restore<Model>`.
   */
  readonly restore: {
    (record: Read<Name>): RestoreResult<Name, F, A>
    (id: IdOf<Name>, expected: Pick<Version, 'revision'>): RestoreResult<Name, F, A>
  }
  /**
   * Deletes a record for good, whether it was deleted before or not. Fails with
   * `StillReferenced` while other records point to it, deleted ones included. The event
   * log keeps its past values. Needs the grant `ForceDelete<Model>`.
   */
  readonly forceDelete: {
    (record: Read<Name>): DeleteResult
    (id: IdOf<Name>, expected: Pick<Version, 'revision'>): DeleteResult
  }
}

type RestoreResult<Name extends string, F extends Fields, A> = Effect.Effect<
  ModelRecord<Name, F, A, OwnOf<true>>,
  WriteError | NotUnique,
  Operations
>

interface ModelMembers<Name extends string, F extends Fields, A, R extends boolean, B extends boolean>
  // The target of a link can be a deleted record, or one in a branch the caller does not see. So a
  // model where either can be never promises one.
  extends Reads<Name, F, A, never, {}, unknown, true extends R | B ? false : true, OwnOf<R>> {
  readonly fields: F
  readonly definition: R extends true
    ? Definition
    : [KeptField<F>] extends [never]
      ? Definition
      : Mistake<`${KeptField<F> & string} is unique with includeDeleted, which needs .recoverable()`>
  /**
   * Creates a record in the caller's scope. Needs the grant `Create<Model>`. `NotFound` is only for
   * a command sent again when its caller no longer sees the record it made.
   */
  readonly create: (
    input: CreateInput<F>,
  ) => Effect.Effect<
    ModelRecord<Name, F, A, OwnOf<R>>,
    AccessDenied | InvalidInput | NotFound | NotUnique | MissingReference,
    Operations
  >
  /**
   * Changes the fields given and leaves the rest. Pass the record you read, or
   * its ID with the revision you read. Fails with `Conflict` when the record
   * has changed since. Needs the grant `Update<Model>`.
   */
  readonly update: {
    (record: Read<Name>, changes: Changes<F>): UpdateResult<Name, F, A, OwnOf<R>>
    (
      id: IdOf<Name>,
      changes: Changes<F>,
      expected: Pick<Version, 'revision'>,
    ): UpdateResult<Name, F, A, OwnOf<R>>
  }
  /**
   * Deletes a record. Takes the same record or ID and revision as `update`. Needs the
   * grant `Delete<Model>`.
   *
   * It is permanent, and fails with `StillReferenced` while other records point to the
   * record. The event log keeps its past values. On a `.recoverable()` model the record
   * and the links to it stay, hidden from every read but `deleted`, until `restore` or
   * `forceDelete`.
   */
  readonly delete: {
    (record: Read<Name>): DeleteResult<R extends true ? never : StillReferenced>
    (
      id: IdOf<Name>,
      expected: Pick<Version, 'revision'>,
    ): DeleteResult<R extends true ? never : StillReferenced>
  }
  /** Finds one record in the caller's scope. Needs the grant `Find<Model>`. */
  readonly find: (
    id: IdOf<Name>,
  ) => Effect.Effect<ModelRecord<Name, F, A, OwnOf<R>>, AccessDenied | NotFound | InvalidRecord, Operations>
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
    const Added extends CheckedActions<
      F,
      Added,
      keyof F | keyof A | Reserved | (R extends true ? 'deletedAt' | keyof Recovery<any, any, any> : never)
    >,
  >(
    added: ActionHandlers<Name, F, Inputs> & Added,
  ) => Model<Name, F, A & Added, R, B>
  /**
   * Lets a deleted record come back. `delete` then only hides it, and the model gains
   * `deleted`, `restore`, `forceDelete` and a `deletedAt` on every record.
   */
  readonly recoverable: [Clash<F, A>] extends [never]
    ? () => Model<Name, F, A, true, B>
    : Mistake<`${Clash<F, A> & string} is taken, and .recoverable() needs that name`>
  /**
   * Says which link decides who sees a record. A role in one branch then reads and changes the records
   * whose link leads to that branch or to anything below it, and nothing else exists for it. On a model
   * that links to itself, name that link: the branch is then the record itself and all below it.
   * Moving or deleting that first record takes a role above it.
   * Without this line only a role for the whole workspace reaches the model.
   */
  readonly access: (rule: { readonly within: LinkTo<F, string> }) => Model<Name, F, A, R, true>
}

type Reserved = (typeof systemFields)[number] | keyof ModelMembers<any, any, any, any, any>

export type Model<
  Name extends string,
  F extends Fields,
  A = {},
  Recoverable extends boolean = false,
  InBranches extends boolean = false,
> = ModelMembers<Name, F, A, Recoverable, InBranches> &
  (Recoverable extends true ? Recovery<Name, F, A> : {}) & {
    readonly [K in keyof A]: ActionReference
  }

/** Any model, whatever its fields and actions. */
export type AnyModel = { readonly definition: Definition }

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

/** One aggregate as the caller wrote it, already checked. */
type AskedFor = Omit<CheckedAggregate, 'where'> & { readonly where?: object }

/** Which records a query reads: the ordinary ones, or the deleted ones. */
interface ReadFrom {
  readonly operation: string
  readonly filter: (given: unknown) => Exit.Exit<Readonly<Record<string, unknown>>, Schema.SchemaError>
  readonly order: (given: unknown) => Exit.Exit<Readonly<Record<string, unknown>>, Schema.SchemaError>
  readonly aggregates: Pick<Definition['aggregates'], 'isMoment'> & {
    readonly decode: (given: unknown) => Exit.Exit<Readonly<Record<string, AskedFor>>, Schema.SchemaError>
  }
  /** What the caller gets for the plain data of one record. */
  readonly record: (data: object) => object
}

const recoveryNames: ReadonlyArray<keyof Recovery<any, any, any>> = ['deleted', 'restore', 'forceDelete']

const build = <Name extends string, F extends Fields, A, R extends boolean, B extends boolean>(
  name: Name,
  fields: F,
  actions: Actions<F>,
  options: ModelOptions,
): Model<Name, F, A, R, B> => {
  const { recoverable, within } = options
  const definition = define(name, fields, actions, options)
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

  const steady = <T, E>(read: Effect.Effect<T, E, Operations>) =>
    read.pipe(
      Effect.retry({ while: (error) => error instanceof Changed, times: 5 }),
      Effect.catchIf((error) => error instanceof Changed, Effect.die),
    )
  const orNotFound = <T, E>(read: Effect.Effect<ReadonlyArray<T>, E, Operations>) =>
    Effect.flatMap(read, ([record]) =>
      record ? Effect.succeed(record) : Effect.fail(new NotFound({ model: name })),
    )
  const decodePage = Schema.decodeUnknownEffect(PageRequest, strict)
  const readFrom = (
    operation: string,
    { query: { where, orderBy }, aggregates }: Pick<Definition, 'query' | 'aggregates'>,
    record: ReadFrom['record'],
  ): ReadFrom => ({
    operation,
    filter: Schema.decodeUnknownExit(where, strict),
    order: Schema.decodeUnknownExit(orderBy, strict),
    aggregates: {
      isMoment: aggregates.isMoment,
      decode: Schema.decodeUnknownExit(aggregates.named as Schema.Codec<any>, strict),
    },
    record,
  })
  const reads = (
    from: ReadFrom,
    chosen: Effect.Effect<Selection, any>,
    { loads = [], whole = false, by }: Partial<Pick<Source, 'loads' | 'whole' | 'by'>> = {},
  ): Query<Name, F, A, any, any, any> & { readonly [source]: Source } => {
    const run = (
      read: 'all' | 'first' | 'count' | 'exists' | 'page' | 'aggregate',
      page: PageRequest = {},
      also: { readonly each?: object; readonly aggregates?: ReadonlyArray<CheckedAggregate> } = {},
    ) => Effect.flatMap(chosen, (query) => call(from.operation, { read, ...query, page, ...also }))
    /** Refused before anything is read, so it depends on the query and not on the data. */
    const withinLimit = (atMost: number) => {
      const total = atMost * recordsWith(loads)
      if (loads.length === 0 || total <= maxLoaded) return Effect.void
      const issue =
        `This could load ${total} records, more than the ${maxLoaded} allowed. ` +
        'Read smaller pages, or give with() a lower limit.'
      return Effect.fail(new InvalidInput({ model: name, issue }))
    }
    const complete = (records: ReadonlyArray<object>): Effect.Effect<ReadonlyArray<any>, any, Operations> =>
      attach(records.map(from.record), loads)
    const readUpTo = (atMost: number, read: 'all' | 'first') =>
      steady(Effect.andThen(withinLimit(atMost), Effect.flatMap(run(read), complete)))
    const readPage = Effect.fnUntraced(function* ({ limit = defaultPage, ...place }: PageRequest) {
      yield* withinLimit(limit)
      const page: Page<object> = yield* run('page', { ...place, limit })
      return { ...page, items: yield* complete(page.items) }
    }, steady)
    const readEach: Source['readEach'] = (field, of, limit) =>
      Effect.gen(function* () {
        const pages: ReadonlyArray<{ of: string; page: Page<object> }> = yield* run('all', {}, {
          each: { field, of, limit },
        })
        // Loaded for all of them at once, then given back to the page each came from.
        const loaded = yield* complete(pages.flatMap(({ page }) => page.items))
        let start = 0
        return new Map(
          pages.map(({ of, page }) => [
            of,
            { ...page, items: loaded.slice(start, (start += page.items.length)) },
          ]),
        )
      })
    const kept = { loads, whole, ...(by === undefined ? {} : { by }) }
    const add = (added: Exit.Exit<object, Schema.SchemaError>, isWhole = whole) =>
      reads(
        from,
        Effect.zipWith(chosen, checked(added), ({ where, orderBy }, further: Partial<Selection>) => ({
          where: [...where, ...(further.where ?? [])],
          orderBy: [...orderBy, ...(further.orderBy ?? [])],
        })),
        { ...kept, whole: isWhole },
      )
    const query: Query<Name, F, A, any, any, any> & { readonly [source]: Source } = {
      // Checked and copied here, so later changes to the caller's object do not count.
      where: (filter) =>
        add(
          Exit.map(from.filter(filter), (valid) => ({
            where: Object.entries(structuredClone(valid)),
          })),
          false,
        ),
      orderBy: (order) => {
        // Checking puts the fields in the model's order, but the caller's order decides.
        const asked = Object.keys(order)
        const inOrder = (valid: Readonly<Record<string, unknown>>) => ({
          orderBy: asked.map((key) => [key, valid[key]]),
        })
        return add(Exit.map(from.order(order), inOrder))
      },
      with: (related, options) => {
        const isTaken = (key: string) =>
          key in fields ||
          key in actions ||
          definition.managed.includes(key) ||
          loads.some((load) => load.key === key)
        const added = Object.entries(related).map(([key, other]) =>
          prepareLoad(definition, key, sourceOf(other), isTaken, options?.limit),
        )
        return reads(from, chosen, { ...kept, loads: [...loads, ...added] }) as never
      },
      by: (link) => {
        if (!definition.links.some(({ field }) => field === `${link}Id`)) {
          throw new TypeError(`${name}.by('${link}'): ${name} has no link of that name.`)
        }
        return reads(from, chosen, { ...kept, by: link }) as never
      },
      [source]: { definition, ...kept, readEach },
      list: () => readUpTo(maxList, 'all'),
      paginate: (request = {}) => Effect.flatMap(checked(decodePage(request)), readPage),
      stream: () =>
        Stream.paginate({}, (request: PageRequest) =>
          Effect.map(readPage({ ...request, limit: maxPage }), ({ items, nextCursor }) => [
            items,
            Option.map(Option.fromNullOr(nextCursor), (after) => ({ after })),
          ]),
        ),
      first: () => orNotFound(readUpTo(1, 'first')),
      find: (id) =>
        orNotFound(
          steady(
            Effect.andThen(
              withinLimit(1),
              Effect.map(readEach('id', [id], 1), (found) => found.get(id)?.items ?? []),
            ),
          ),
        ) as never,
      count: () => run('count'),
      exists: () => Effect.map(run('exists'), (found: number) => found > 0),
      aggregate: (asked) => {
        // Checked and copied here, as `where` does.
        const valid = Exit.map(from.aggregates.decode(asked), (named) =>
          Object.entries(named).map(([key, { where = {}, ...one }]) => {
            return [key, { ...one, where: Object.entries(structuredClone(where)) }] as const
          }),
        )
        return Effect.gen(function* () {
          const named = yield* checked(valid)
          const { values } = yield* run('aggregate', {}, { aggregates: named.map(([, one]) => one) })
          const results = named.map(([key, { field }], index) => {
            const value = values[index]
            const isMoment = value !== null && from.aggregates.isMoment(field)
            return [key, isMoment ? new Date(value) : value]
          })
          return Object.fromEntries(results)
        })
      },
    }
    return query
  }

  const everything = Effect.succeed({ where: [], orderBy: [] })
  const all = reads(readFrom(`List${name}`, definition, withMethods), everything, {
    // A link can lead to a deleted record or to one in a hidden branch, which no ordinary read gives.
    whole: !recoverable && within === undefined,
  })
  type Expected = Pick<Version, 'revision'>
  const removeWith = (operation: string) => (target: string | Version, expected?: Expected) =>
    decodeVersion(target, expected).pipe(
      Effect.flatMap((version) => call(operation, version)),
      Effect.asVoid,
    )
  const recovery = definition.deleted && {
    // Its own copy, because these records have no actions to run.
    deleted: reads(
      readFrom(definition.deleted.operation, definition.deleted, (data) => ({ ...data })),
      everything,
    ),
    restore: (target: string | Version, expected?: Expected) =>
      decodeVersion(target, expected).pipe(
        Effect.flatMap((version) => call(`Restore${name}`, version)),
        Effect.map((receipt) => withMethods(receipt.reply)),
      ),
    forceDelete: removeWith(`ForceDelete${name}`),
  }
  const members: Omit<ModelMembers<Name, F, A, false, false>, 'definition' | 'recoverable' | 'access'> = {
    ...(all as Reads<Name, F, A, never, {}, unknown, true, {}>),
    fields,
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
    delete: removeWith(`Delete${name}`),
    find: (id) => Effect.map(call(`Find${name}`, { id }), withMethods),
    isId: (value): value is IdOf<Name> =>
      typeof value === 'string' && isIdOf(definition.prefix).test(value),
    actions: (added) => {
      for (const key of Object.keys(added)) {
        const taken = key in result || key in fields || definition.managed.includes(key)
        if (taken || calledByJavaScript.includes(key)) {
          throw new TypeError(`${name}.${key} already means something else. Rename the action.`)
        }
      }
      return build(name, fields, { ...actions, ...(added as unknown as Actions<F>) }, options) as never
    },
  }
  const references = Object.fromEntries(
    definition.actions.map(({ key, model, operation }) => [key, Object.freeze({ model, operation })]),
  )
  const result = {
    ...members,
    ...recovery,
    definition,
    recoverable: () => {
      const taken = [...recoveryNames, 'deletedAt'].find((key) => key in actions)
      if (taken) {
        throw new TypeError(`${name}.${taken} is taken, and .recoverable() needs that name. Rename the action.`)
      }
      return build(name, fields, actions, { ...options, recoverable: true })
    },
    access: (rule: { readonly within: string }) => build(name, fields, actions, { ...options, within: rule.within }),
    ...references,
  }
  return result as unknown as Model<Name, F, A, R, B>
}

/**
 * Declares a model. The name sets its table, ID prefix and operation names.
 *
 * @experimental
 */
export const model = <const Name extends string, const F extends Fields>(
  name: Name,
  fields: F,
): Model<Name, Stored<F, Name>> => build(name, stored(name, fields), {}, { recoverable: false })
