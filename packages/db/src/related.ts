import * as Data from 'effect/Data'
import * as Effect from 'effect/Effect'
import type { Mistake } from './action.ts'
import type { Definition } from './definition.ts'
import type { Fields, IdOf } from './fields.ts'
import type { Operations } from './model.ts'
import type { Page } from './page.ts'

/** How many records of each to-many relationship come with one record when you do not say. */
export const defaultRelated = 5
/** The most records of one to-many relationship that come with one record. */
export const maxRelated = 50
/** The most records one read can give, related ones included. A full `list` fits two levels of 5 each. */
export const maxLoaded = 40_000
/** How many relationships can follow one another, as in company, deals, buyer. */
export const maxDepth = 3

/** Reads the related records of many records at once, a page for each value of `field`. */
export type ReadEach = (
  field: string,
  of: ReadonlyArray<string>,
  limit: number,
) => Effect.Effect<ReadonlyMap<string, Page<object>>, any, Operations>

/** What a model or query tells another one that loads it. */
export interface Source {
  readonly definition: Definition
  /** The field chosen with `by`, without its `Id`. */
  readonly by?: string
  /** Whether it holds every record the caller may see, because no `where` narrows it. */
  readonly whole: boolean
  readonly loads: ReadonlyArray<Load>
  readonly readEach: ReadEach
}

/** Kept under a symbol, so it is neither printed nor offered by an editor. */
export const source: unique symbol = Symbol('@ta-sdk/db/source')

export interface Load {
  readonly key: string
  /** The field of the related record to match, and the field of this record it must equal. */
  readonly match: readonly [theirs: string, ours: string]
  readonly many: boolean
  /** Whether a record always has one, so a missing one means it changed meanwhile. */
  readonly always: boolean
  readonly limit: number
  readonly from: Source
}

/** Types that let `with` check a relationship. They hold no value. */
export interface Related<Name extends string, F extends Fields, Shape, By, Whole> {
  readonly '~related'?: {
    readonly name: Name
    readonly fields: F
    readonly record: Shape
    readonly by: By
    readonly whole: Whole
  }
}
export type AnyRelated = Related<any, any, any, any, any>

type About<R> = R extends { readonly '~related'?: infer Facts } ? NonNullable<Facts> : never
type Shape<R> = About<R> extends { readonly record: infer Record } ? Record : never
type NameOf<R> = About<R> extends { readonly name: infer Name extends string } ? Name : never
type FieldsOf<R> = About<R> extends { readonly fields: infer F extends Fields } ? F : never
type By<R> = About<R> extends { readonly by: infer Chosen } ? Chosen : never

/** The links of these fields to the named model that callers can read, without their `Id`. */
export type LinkTo<F extends Fields, Name extends string> = {
  [K in keyof F]: F[K]['~types']['kind'] extends 'link'
    ? F[K]['~types']['access'] extends 'private'
      ? never
      : NonNullable<F[K]['~types']['value']> extends IdOf<Name>
        ? K extends `${infer Key}Id`
          ? Key
          : never
        : never
    : never
}[keyof F]

type IsOne<T> = [T] extends [never]
  ? false
  : (T extends unknown ? (value: T) => void : never) extends (value: infer All) => void
    ? [T] extends [All]
      ? true
      : false
    : false

/** Each relationship as given, or the reason it cannot be loaded. */
export type CheckedLoads<Name extends string, F extends Fields, Taken, W> = {
  readonly [K in keyof W]: K extends Taken
    ? Mistake<`${K & string} already means something else on this record`>
    : `${K & string}Id` extends keyof F
      ? K extends LinkTo<F, NameOf<W[K]>>
        ? W[K]
        : Mistake<`${K & string} is private or points to another model`>
      : [LinkTo<FieldsOf<W[K]>, Name>] extends [never]
        ? Mistake<`${NameOf<W[K]>} has no readable link to ${Name}`>
        : IsOne<LinkTo<FieldsOf<W[K]>, Name> & By<W[K]>> extends true
          ? W[K]
          : Mistake<`Choose which link to follow with by()`>
}

/** A required link always has its record, unless the related query leaves some out. */
type One<Link, R> = About<R> extends { readonly whole: true }
  ? Link extends { readonly '~types': { readonly value: infer Value; readonly optional: infer Optional } }
    ? null extends Value
      ? Shape<R> | null
      : true extends Optional
        ? Shape<R> | null
        : Shape<R>
    : never
  : Shape<R> | null

/** What loading adds to each record: one record, or a page of them. */
export type Loaded<F extends Fields, W> = {
  readonly [K in keyof W]: `${K & string}Id` extends keyof F
    ? One<F[`${K & string}Id`], W[K]>
    : Page<Shape<W[K]>>
}

export const sourceOf = (related: AnyRelated): Source => (related as { readonly [source]: Source })[source]

const depthOf = (loads: ReadonlyArray<Load>): number =>
  loads.length === 0 ? 0 : 1 + Math.max(...loads.map(({ from }) => depthOf(from.loads)))

/** Finds how two models are linked. Every mistake here is in the app's code, so it throws. */
export const prepareLoad = (
  parent: Definition,
  key: string,
  from: Source,
  isTaken: (key: string) => boolean,
  limit: number = defaultRelated,
): Load => {
  const at = `${parent.name}.with({ ${key} })`
  const { definition: child, by } = from
  if (isTaken(key)) throw new TypeError(`${at}: ${key} already means something else. Rename it.`)
  if (!Number.isInteger(limit) || limit < 1 || limit > maxRelated) {
    throw new TypeError(`${at}: limit must be a whole number from 1 to ${maxRelated}, not ${limit}.`)
  }
  if (depthOf(from.loads) >= maxDepth) {
    throw new TypeError(`${at}: at most ${maxDepth} relationships can follow one another.`)
  }
  const canRead = (definition: Definition, field: string) =>
    definition.fields[field]?.settings.access !== 'private'

  const own = parent.links.find(({ field }) => field === `${key}Id`)
  if (own) {
    if (own.target.name !== child.name || !canRead(parent, own.field)) {
      throw new TypeError(`${at}: ${key} is private or points to another model than ${child.name}.`)
    }
    const { optional, nullable } = parent.fields[own.field]!.settings
    return {
      key,
      match: ['id', own.field],
      many: false,
      always: !optional && !nullable && from.whole,
      limit: 1,
      from,
    }
  }
  const links = child.links.filter(
    ({ field, target }) => target.name === parent.name && canRead(child, field),
  )
  const chosen = by === undefined ? links : links.filter(({ field }) => field === `${by}Id`)
  const [link] = chosen
  if (!link) throw new TypeError(`${at}: ${child.name} has no readable link to ${parent.name}.`)
  if (chosen.length > 1) {
    const choices = chosen.map(({ field }) => `by('${field.slice(0, -2)}')`).join(' or ')
    throw new TypeError(`${at}: ${child.name} links to ${parent.name} more than once. Add ${choices}.`)
  }
  return { key, match: [link.field, 'id'], many: true, always: false, limit, from }
}

/** The most records that one record can become, itself included. */
export const recordsWith = (loads: ReadonlyArray<Load>): number =>
  loads.reduce((total, { limit, from }) => total + limit * recordsWith(from.loads), 1)

/** A record was pointed elsewhere, and its old target deleted, between two reads. Reading again settles it. */
export class Changed extends Data.TaggedError('Changed') {}

const nothing: Page<object> = { items: [], hasMore: false, nextCursor: null }

/** Adds to each record what it is related to, with one read for each relationship. */
export const attach = Effect.fnUntraced(function* (
  records: ReadonlyArray<object>,
  loads: ReadonlyArray<Load>,
): Effect.fn.Return<ReadonlyArray<object>, any, Operations> {
  // Also without records, so a missing grant shows before there is any data.
  for (const { key, match: [theirs, ours], many, always, limit, from } of loads) {
    const idOf = (record: object) => (record as Readonly<Record<string, string | null>>)[ours]
    const ids = new Set(records.map(idOf).filter((id) => typeof id === 'string'))
    const found = yield* from.readEach(theirs, [...ids], limit)
    for (const record of records) {
      const page = found.get(idOf(record) ?? '') ?? nothing
      const [one = null] = page.items
      if (always && one === null) return yield* new Changed()
      Object.assign(record, { [key]: many ? page : one })
    }
  }
  return records
})
