import { and, sql, type SQL } from 'drizzle-orm'
import type { SQLiteTable } from 'drizzle-orm/sqlite-core'
import * as Effect from 'effect/Effect'
import * as Schema from 'effect/Schema'
import type { Mistake } from './action.ts'
import type { Database } from './database.ts'
import { type AnyField, type Fields, isNumeric, isOrdered } from './fields.ts'
import type { Filter, IsOrdered, prepareQuery, ComparableKey } from './query.ts'
import type { Sight } from './reach.ts'

/** The most numbers one `aggregate` gives. D1 refuses more than 100 columns, and some take two. */
export const maxAggregates = 40

const kinds = ['count', 'sum', 'avg', 'min', 'max'] as const
type Kind = (typeof kinds)[number]

interface Options<Where> {
  /** Narrows only this one, further than the query already does. Takes what `where` on the query takes. */
  readonly where?: Where
}

/** What `count`, `sum`, `avg`, `min` and `max` give: plain data that says what to calculate. */
export type Aggregate<K extends Kind, Field, Where> = Options<Where> & {
  readonly kind: K
  readonly field: Field
}
export interface Count<Where> extends Options<Where> {
  readonly kind: 'count'
}

/**
 * How many records match. 0 when none do.
 *
 * @experimental
 */
export const count = <const Where = {}>(options: Options<Where> = {}): Count<Where> => ({ ...options, kind: 'count' })

const over =
  <K extends Kind>(kind: K) =>
  <const Field extends string, const Where = {}>(
    field: Field,
    options: Options<Where> = {},
  ): Aggregate<K, Field, Where> => ({ ...options, kind, field })

/**
 * Adds up a number field. Empty fields are left out, and the sum of nothing is 0. The sum of an
 * `integer` field is exact. A sum past what JavaScript holds makes the whole call fail with
 * `SumTooLarge`. The sum of a `number` field can be off in its last digits, as `0.1 + 0.2` is.
 *
 * @experimental
 */
export const sum = over('sum')
/**
 * The average of a number field. Empty fields are left out, also of the number it divides by.
 * `null` when nothing is left. It can be off in its last digits. Decimals too large to add up
 * make the whole call fail with `SumTooLarge`.
 *
 * @experimental
 */
export const avg = over('avg')
/**
 * The lowest number, or the earliest date or datetime. Empty fields are left out. `null` when
 * nothing is left.
 *
 * @experimental
 */
export const min = over('min')
/**
 * The highest number, or the latest date or datetime. Empty fields are left out. `null` when
 * nothing is left.
 *
 * @experimental
 */
export const max = over('max')

type SystemValues = { readonly revision: number; readonly createdAt: Date; readonly updatedAt: Date }

type OrderedKey<F extends Fields> = {
  [K in ComparableKey<F>]: IsOrdered<F[K]> extends true ? K : never
}[ComparableKey<F>]

/** The value of each field that has a lowest and a highest one, and that callers may read. */
export type OrderedValues<F extends Fields> = SystemValues & {
  readonly [K in OrderedKey<F>]: NonNullable<F[K]['~types']['value']>
}
type NumberKey<Values> = { [K in keyof Values]: Values[K] extends number ? K : never }[keyof Values]

/** One number to calculate from the records of a query. */
export type Asked<Name extends string, F extends Fields> =
  | Count<Filter<Name, F>>
  | Aggregate<'sum' | 'avg', NumberKey<OrderedValues<F>>, Filter<Name, F>>
  | Aggregate<'min' | 'max', keyof OrderedValues<F>, Filter<Name, F>>

type TestOf<Condition> = Condition extends Date ? never : Condition extends object ? keyof Condition : never
/** The names in a `where` that the filter does not have: of a field, or of a test such as `min`. */
type Misnamed<Allowed, Where> = {
  [K in keyof Where]-?: K extends keyof Allowed ? Exclude<TestOf<Where[K]>, TestOf<Allowed[K]>> : K
}[keyof Where]

/** Refuses a name that `where` on the query would refuse, beside one that is fine. */
export type OnlyKnown<Name extends string, F extends Fields, G> = {
  readonly [K in keyof G]: G[K] extends Options<infer Where>
    ? [Misnamed<Filter<Name, F>, Where>] extends [never]
      ? unknown
      : Mistake<`${Misnamed<Filter<Name, F>, Where> & string} is not accepted in this where`>
    : unknown
}

type ResultOf<F extends Fields, A> = A extends { readonly kind: 'count' | 'sum' }
  ? number
  : A extends { readonly kind: 'avg' }
    ? number | null
    : A extends { readonly field: infer Field extends keyof OrderedValues<F> }
      ? OrderedValues<F>[Field] | null
      : never

/** One result for each aggregate, under the name it was given. */
export type Results<F extends Fields, G> = { readonly [K in keyof G]: ResultOf<F, G[K]> }

/** An aggregate after its check, with its conditions as pairs. */
export interface CheckedAggregate {
  readonly kind: Kind
  readonly field?: string
  readonly where: ReadonlyArray<readonly [string, unknown]>
}

/** One result. A moment is still its number of milliseconds. */
type Value = number | string | null
/** What a driver gives. SQLite on Node gives whole numbers as `bigint`, and D1 as `number`. */
type Raw = Value | bigint

// A sum of whole numbers passes what a driver can hold long before SQLite fails. So SQLite adds
// up the high and the low part of each on its own, and they are put together here.
const lowBits = 26
const highPart = sql.raw(`>> ${lowBits}`)
const lowPart = sql.raw(`& ${2 ** lowBits - 1}`)

const wholeSum = (parts: ReadonlyArray<Value>): number | undefined => {
  // There are no parts without values. One past a safe number may be rounded already.
  const [high, low] = parts.map((part) => Number(part ?? 0))
  if (!Number.isSafeInteger(high) || !Number.isSafeInteger(low)) return undefined
  const total = Number((BigInt(high!) << BigInt(lowBits)) + BigInt(low!))
  return Number.isSafeInteger(total) ? total : undefined
}

/** The SQL of one aggregate over `value`, and how to read its result. `undefined` means too large. */
const calculate = (kind: Kind, isWhole: boolean, value: SQL) => {
  if (kind === 'count' || kind === 'min' || kind === 'max') {
    return { columns: [sql`${sql.raw(kind)}(${value})`], read: ([found]: ReadonlyArray<Value>) => found }
  }
  if (kind === 'sum' && isWhole) {
    return {
      columns: [sql`sum(${value} ${highPart})`, sql`sum(${value} ${lowPart})`],
      read: wholeSum,
    }
  }
  return {
    // The count tells an empty sum from one that SQLite gives up on, since both are `null`.
    columns: [sql`${sql.raw(kind)}(${value})`, sql`count(${value})`],
    read: ([found, filled]: ReadonlyArray<Value>) => {
      if (filled === 0) return kind === 'sum' ? 0 : null
      return Number.isFinite(found) ? found : undefined
    },
  }
}

/** Checks what callers ask of `aggregate` and runs it, for the fields they may read. */
export const prepareAggregates = (
  readable: ReadonlyArray<readonly [string, AnyField]>,
  table: SQLiteTable & Record<string, any>,
  query: ReturnType<typeof prepareQuery>,
) => {
  const types = new Map<string, AnyField['settings']['type']>([
    ['revision', 'integer'],
    ['createdAt', 'datetime'],
    ['updatedAt', 'datetime'],
    ...readable.map(([key, { settings }]) => [key, settings.type] as const),
  ])
  const ordered = [...types.keys()].filter((key) => isOrdered(types.get(key)!))
  const numbers = ordered.filter((key) => isNumeric(types.get(key)!))
  const fields = { sum: numbers, avg: numbers, min: ordered, max: ordered }

  const shape = { kind: Schema.Literals(kinds), field: Schema.optionalKey(Schema.Literals(ordered)) }
  const fits = Schema.makeFilter(({ kind, field }: { readonly kind: Kind; readonly field?: string }) => {
    const refuse = (issue: string) => ({ path: ['field'], issue })
    if (kind === 'count') return field === undefined ? undefined : refuse('count takes no field')
    if (field !== undefined && fields[kind].includes(field)) return undefined
    return refuse(`Expected a field that ${kind} takes: ${fields[kind].join(', ')}`)
  })
  const fewText = `1 to ${maxAggregates} aggregates`
  const isFew = Schema.makeFilter(
    (asked: object) => {
      const { length } = Object.keys(asked)
      return length >= 1 && length <= maxAggregates
    },
    { expected: fewText },
  )
  const asked = Schema.Struct({ ...shape, where: Schema.optionalKey(query.where) }).check(fits as never)
  const checked = Schema.Struct({ ...shape, where: query.conditions }).check(fits as never)
  // Set on an object, this name would vanish instead of naming a result.
  const name = Schema.String.check(
    Schema.makeFilter((key: string) => key !== '__proto__', { expected: 'another name than __proto__' }),
  )

  return {
    /** The fields each kind takes. `count` takes none. */
    fields,
    /** One aggregate as callers write it. */
    asked,
    /** All of them, under the names the results get. */
    named: Schema.Record(name, asked).check(isFew as never),
    /** The same without names, as the operation takes them. */
    checked: Schema.Array(checked).check(isFew as never),
    isMoment: (field: string | undefined) => field !== undefined && types.get(field) === 'datetime',
    /** Reads all of them at once. Gives a text when the filters are too much for one query. */
    run: Effect.fnUntraced(function* (
      drizzle: Database['Service']['drizzle'],
      aggregates: ReadonlyArray<CheckedAggregate>,
      where: CheckedAggregate['where'],
      sight: Sight,
      /** The records the caller sees, before any filter. */
      seen: SQL | undefined,
    ) {
      // The operation can also be called without any, since its other reads take none.
      if (aggregates.length === 0) return { refused: `Expected ${fewText}` }
      const filters = query.matchingEach(sight, [where, ...aggregates.map((one) => one.where)])
      if (typeof filters === 'string') return { refused: filters }
      const [filter, ...own] = filters
      // Chosen per record first, so that each condition is in the statement once.
      const chosen = sight
        .from(drizzle, query.rules, query.walksIn([where, ...aggregates.map((one) => one.where)].flat()))
        .select(
          Object.fromEntries(
            aggregates.map(({ field }, index) => {
              const name = `v${index}`
              const value = field === undefined ? sql`1` : sql`${table[field]}`
              const matches = own[index] ?? sql`1`
              return [name, sql`case when ${matches} then ${value} end`.as(name)]
            }),
          ),
        )
        .from(table)
        .where(and(seen, filter))
        .as('chosen')
      const parts = aggregates.map(({ kind, field = '' }, index) =>
        calculate(kind, types.get(field) === 'integer', sql`${chosen[`v${index}`]}`),
      )
      const columns = parts.flatMap(({ columns }, index) =>
        columns.map((column, part) => [`r${index}_${part}`, column.as(`r${index}_${part}`)] as const),
      )
      const [row = {}] = (yield* drizzle
        .select(Object.fromEntries(columns))
        .from(chosen)
        .pipe(Effect.orDie)) as ReadonlyArray<Record<string, Raw>>
      const values: Array<Value> = []
      for (const [index, { columns, read }] of parts.entries()) {
        const value = read(
          columns.map((_, part) => {
            const raw = row[`r${index}_${part}`] ?? null
            return typeof raw === 'bigint' ? Number(raw) : raw
          }),
        )
        if (value === undefined) return { tooLarge: aggregates[index]!.field ?? '' }
        // The database can give minus zero for an average. Records never hold one either.
        values.push(typeof value === 'number' ? value + 0 : value)
      }
      return { values }
    }),
  }
}
