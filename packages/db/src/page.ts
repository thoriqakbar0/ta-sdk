import { and, eq, gt, isNotNull, isNull, lt, or, type SQL } from 'drizzle-orm'
import type { SQLiteTable } from 'drizzle-orm/sqlite-core'
import * as Effect from 'effect/Effect'
import * as Option from 'effect/Option'
import * as Schema from 'effect/Schema'

/** Part of a result, as plain data. */
export interface Page<T> {
  readonly items: ReadonlyArray<T>
  /** Whether another record matched when this page was read. */
  readonly hasMore: boolean
  /** Pass it as `after` to read on. `null` exactly when `hasMore` is false. */
  readonly nextCursor: string | null
}

/** How many records `paginate` reads when you do not say. */
export const defaultPage = 50
/** The most records one page can hold. */
export const maxPage = 250
/** How many records of each to-many relationship come with one record when you do not say. */
export const defaultRelated = 5
/** The most records of one to-many relationship that come with one record. */
export const maxRelated = 50

/** Which page `paginate` reads. Give `after` or `page`, not both. Without either it is the first. */
export interface PageRequest {
  /** 1 to 250 records. 50 when left out. */
  readonly limit?: number
  /** The `nextCursor` of the page before. */
  readonly after?: string
  /** Counted from 1. */
  readonly page?: number
}

const upTo = (maximum: number) => Schema.Int.check(Schema.isBetween({ minimum: 1, maximum }))
const fields = {
  limit: Schema.optionalKey(upTo(maxPage)),
  after: Schema.optionalKey(Schema.String),
}

/** The same without numbered pages, which may skip or repeat a record as others come and go. */
export const CursorRequest = Schema.Struct(fields)

export const PageRequest = Schema.Struct({
  ...fields,
  page: Schema.optionalKey(upTo(1_000_000_000)),
}).check(
  Schema.makeFilter(({ after, page }) => after === undefined || page === undefined, {
    expected: 'after or page, not both',
  }),
)

/** One field that decides the order, first one first. */
type Key = readonly [field: string, way: 'asc' | 'desc']

/** The fields that decide the order. The last is always `id`, so no two records are equal. */
export const sortKeys = (orders: ReadonlyArray<Key>): ReadonlyArray<Key> => {
  const keys = new Map<string, 'asc' | 'desc'>()
  for (const [field, way] of [...orders, ['createdAt', 'asc'], ['id', 'asc']] as const) {
    if (!keys.has(field)) keys.set(field, way)
    if (field === 'id') break
  }
  return [...keys]
}

/** Everything a cursor belongs to. It is refused when any of it differs. */
interface Source {
  readonly model: string
  readonly scope: string
  /** The branches of a caller who has only those. */
  readonly within: ReadonlyArray<string> | undefined
  readonly where: ReadonlyArray<readonly [string, unknown]>
  readonly keys: ReadonlyArray<Key>
}

const fingerprint = ({ model, scope, within, where, keys }: Source) => {
  // Conditions may come in any order, because all of them must hold.
  const conditions = where.map((condition) => JSON.stringify(condition)).sort()
  const text = JSON.stringify([model, scope, conditions, keys, ...(within ? [[...within].sort()] : [])])
  return Effect.map(
    Effect.promise(() => crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))),
    (hash) => Array.from(new Uint8Array(hash, 0, 16), (byte) => byte.toString(16).padStart(2, '0')).join(''),
  )
}

type Values = Readonly<Record<string, Schema.Codec<any>>>

/**
 * A cursor holds the sort values of the last record read, which its reader has
 * already seen. It gives no access: changing it only moves where a page starts.
 */
const cursorOf = (values: Values, keys: ReadonlyArray<Key>) => {
  const place = Schema.Tuple([
    Schema.String,
    ...keys.map(([field]) => Schema.NullOr(values[field]!)),
  ])
  return Schema.StringFromBase64Url.pipe(
    Schema.decodeTo(Schema.fromJsonString(Schema.toCodecJson(place))),
  )
}

export const writeCursor = Effect.fnUntraced(function* (
  values: Values,
  source: Source,
  last: Readonly<Record<string, unknown>>,
) {
  const place = source.keys.map(([field]) => last[field] ?? null)
  const mark = yield* fingerprint(source)
  return Schema.encodeUnknownSync(cursorOf(values, source.keys))([mark, ...place])
})

/** The sort values a cursor holds, or nothing when it does not belong to this query. */
export const readCursor = Effect.fnUntraced(function* (
  values: Values,
  source: Source,
  cursor: string,
) {
  const read = Schema.decodeUnknownOption(cursorOf(values, source.keys))(cursor)
  if (Option.isNone(read)) return undefined
  const [mark, ...place] = read.value
  return mark === (yield* fingerprint(source)) ? place : undefined
})

/** Matches what comes after the given place. SQLite sorts an empty field below every value. */
export const past = (
  table: SQLiteTable & Record<string, any>,
  keys: ReadonlyArray<Key>,
  at: ReadonlyArray<unknown>,
): SQL | undefined => {
  const [[field, way] = [], ...others] = keys
  if (field === undefined) return undefined
  const [value, ...rest] = at
  const column = table[field]
  const same = value === null ? isNull(column) : eq(column, value)
  const deeper = past(table, others, rest)
  const tied = deeper && and(same, deeper)
  if (value === null) return way === 'asc' ? or(isNotNull(column), tied) : tied
  return way === 'asc' ? or(gt(column, value), tied) : or(lt(column, value), isNull(column), tied)
}
