import { and, asc, desc, eq, gte, inArray, isNotNull, isNull, lte, ne, or, type SQL, sql } from 'drizzle-orm'
import type { SQLiteTable } from 'drizzle-orm/sqlite-core'
import { SQLiteDialect } from 'drizzle-orm/sqlite-core/dialect'
import * as Schema from 'effect/Schema'
import {
  type AnyField,
  type Fields,
  isOrdered,
  isOwnLink,
  type OwnLink,
  type PublicRecord,
} from './fields.ts'
import { sortKeys } from './page.ts'
import { andBelow } from './tree.ts'

/** Tests beside plain equality. All that are given must hold. */
type Tests<Value, Ordered, Own> = {
  /** Anything but this value. A record with an empty field matches too, unless this is `null`. */
  readonly not?: Value
  /** Any one of these values. */
  readonly oneOf?: ReadonlyArray<Value>
} & (Ordered extends true
  ? {
      /** This value or higher. An empty field never matches. */
      readonly min?: NonNullable<Value>
      /** This value or lower. An empty field never matches. */
      readonly max?: NonNullable<Value>
    }
  : {}) &
  (Own extends true
    ? {
        /** This record or any below it. So `parentId: { within: id }` finds everything below `id`. */
        readonly within?: NonNullable<Value>
      }
    : {})

type Condition<Value, Ordered, Own = false> = Value | Tests<Value, Ordered, Own>

type Types<F extends AnyField> = F['~types']
type IsOrdered<F extends AnyField> = Types<F>['kind'] extends 'ordered'
  ? true
  : NonNullable<Types<F>['value']> extends number
    ? true
    : false
/** An optional field can be empty, and `null` stands for that. */
type Comparable<F extends AnyField> =
  | Types<F>['value']
  | (true extends Types<F>['optional'] ? null : never)

type ReadableKey<F extends Fields> = {
  [K in keyof F]: Types<F[K]>['access'] extends 'private' ? never : K
}[keyof F]

/** What `where` takes: any field a caller may read, and every condition must hold. */
export type Filter<Name extends string, F extends Fields> = {
  readonly id?: Condition<PublicRecord<F, Name>['id'], false>
  readonly revision?: Condition<number, true>
  readonly createdAt?: Condition<Date, true>
  readonly updatedAt?: Condition<Date, true>
} & { readonly [K in ReadableKey<F>]?: Condition<Comparable<F[K]>, IsOrdered<F[K]>, K extends OwnLink<Name, F> ? true : false> }

/** What `orderBy` takes. The first field named counts most. */
export type Order<F extends Fields> = {
  readonly [K in ReadableKey<F> | 'id' | 'revision' | 'createdAt' | 'updatedAt']?: 'asc' | 'desc'
}

/** D1 refuses much larger statements: 100 bound values, or about 100 joined conditions. */
const maxValues = 90
const maxConditions = 50

const dialect = new SQLiteDialect()

interface Filterable {
  readonly value: Schema.Codec<any>
  readonly ordered: boolean
  /** Whether it points to its own model. */
  readonly own?: boolean
}

const isGiven = Schema.makeFilter((tests: object) => Object.keys(tests).length > 0, {
  expected: 'a value, or at least one of not, oneOf, min and max',
})
const isGivenOwn = Schema.makeFilter((tests: object) => Object.keys(tests).length > 0, {
  expected: 'a value, or at least one of not, oneOf and within',
})

const condition = ({ value, ordered, own = false }: Filterable, canBeEmpty: boolean): Schema.Codec<any> => {
  const comparable = canBeEmpty ? Schema.NullOr(value) : value
  const limit = Schema.optionalKey(value)
  const tests = Schema.Struct({
    not: Schema.optionalKey(comparable),
    oneOf: Schema.optionalKey(Schema.Array(comparable)),
    ...(ordered ? { min: limit, max: limit } : {}),
    ...(own ? { within: limit } : {}),
  })
  return Schema.Union([comparable, tests.check(own ? isGivenOwn : isGiven)]) as never
}

/** Turns what callers pass to `where` and `orderBy` into SQL, for the fields they may read. */
export const prepareQuery = (
  readable: ReadonlyArray<readonly [string, AnyField]>,
  id: Schema.Codec<any>,
  table: SQLiteTable & Record<string, any>,
) => {
  const instant = { value: Schema.Date, ordered: true }
  const conditions = {
    id: condition({ value: id, ordered: false }, false),
    revision: condition({ value: Schema.Int, ordered: true }, false),
    createdAt: condition(instant, false),
    updatedAt: condition(instant, false),
    ...Object.fromEntries(
      readable.map(([key, field]) => [
        key,
        condition(
          { value: field.type, ordered: isOrdered(field.settings.type), own: isOwnLink(field) },
          field.settings.optional || field.settings.nullable,
        ),
      ]),
    ),
  }
  const optional = <T>(schemas: Readonly<Record<string, Schema.Codec<T>>>) =>
    Schema.Struct(
      Object.fromEntries(
        Object.entries(schemas).map(([key, schema]) => [key, Schema.optionalKey(schema)]),
      ),
    ) as Schema.Codec<Readonly<Record<string, T>>>
  const direction = Schema.Literals(['asc', 'desc'])
  const pairs = (schemas: Readonly<Record<string, Schema.Codec<any>>>) =>
    Schema.Union(
      Object.entries(schemas).map(([key, schema]) => Schema.Tuple([Schema.Literal(key), schema])),
    )

  const oneOf = (column: any, values: ReadonlyArray<unknown>) => {
    const filled = values.filter((value) => value !== null)
    // One bound value for the whole list. A fraction could change on its way through JSON.
    const listed =
      column.getSQLType() === 'real'
        ? inArray(column, filled)
        : sql`${column} in (select value from json_each(${JSON.stringify(
            filled.map((value) => column.mapToDriverValue(value)),
          )}))`
    return filled.length < values.length ? or(listed, isNull(column)) : listed
  }
  const equals = (column: any, value: unknown) => (value === null ? isNull(column) : eq(column, value))
  const differs = (column: any, value: unknown) =>
    value === null ? isNotNull(column) : or(ne(column, value), isNull(column))

  const valuesIn = (part: SQL) => dialect.sqlToQuery(part).params.length

  const matches = (key: string, given: any): ReadonlyArray<SQL | undefined> => {
    const column = table[key]
    const isTests = typeof given === 'object' && given !== null && !(given instanceof Date)
    if (!isTests) return [equals(column, given)]
    return [
      'not' in given ? differs(column, given.not) : undefined,
      'oneOf' in given ? oneOf(column, given.oneOf) : undefined,
      'min' in given ? gte(column, given.min) : undefined,
      'max' in given ? lte(column, given.max) : undefined,
      'within' in given ? sql`${column} in ${andBelow(table, key, given.within)}` : undefined,
    ]
  }

  return {
    keys: Object.keys(conditions),
    where: optional(conditions),
    orderBy: optional(Object.fromEntries(Object.keys(conditions).map((key) => [key, direction]))),
    /**
     * The same two as pairs of a field and what it takes. As pairs, a field that
     * callers may not name fails, where a struct would drop it and match more.
     */
    conditions: Schema.Array(pairs(conditions)),
    order: Schema.Array(Schema.Tuple([Schema.Literals(Object.keys(conditions)), direction])),
    /** The value of each field on its own, for a cursor. */
    values: {
      id,
      revision: Schema.Int,
      createdAt: Schema.Date,
      updatedAt: Schema.Date,
      ...Object.fromEntries(readable.map(([key, { type }]) => [key, type])),
    } as Readonly<Record<string, Schema.Codec<any>>>,
    /**
     * Every condition of every `where` must hold. Gives a text when there are
     * too many. `sortedBy` counts the fields a later page must compare as well,
     * so a query that has a first page has all of them.
     */
    matching: (filters: ReadonlyArray<readonly [string, unknown]>, sortedBy = 0) => {
      const given = filters.flatMap(([key, value]) => matches(key, value))
      const all = given.filter((part) => part !== undefined)
      if (all.length > maxConditions) {
        return `This filter has ${all.length} conditions, more than the ${maxConditions} allowed.`
      }
      const values = all.reduce((total, part) => total + valuesIn(part), 2 * sortedBy)
      if (values > maxValues) {
        const sorting = sortedBy === 0 ? '' : ' Each field that sorts pages counts as two.'
        return `This filter holds ${values} values, more than the ${maxValues} allowed.${sorting}`
      }
      return and(...all)
    },
    /** Records that are equal so far come oldest first. */
    sorting: (orders: ReadonlyArray<readonly [string, 'asc' | 'desc']>) =>
      sortKeys(orders).map(([key, way]) => (way === 'asc' ? asc(table[key]) : desc(table[key]))),
  }
}
