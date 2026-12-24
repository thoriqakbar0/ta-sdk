import { and, asc, desc, eq, gte, inArray, isNotNull, isNull, lte, ne, or, type SQL, sql } from 'drizzle-orm'
import { SQLiteDialect } from 'drizzle-orm/sqlite-core/dialect'
import * as Schema from 'effect/Schema'
import {
  type AnyField,
  type Fields,
  isOrdered,
  isSearched,
  type OwnLink,
  type PublicRecord,
  type Target,
  treeOf,
  wholeText,
} from './fields.ts'
import { sortKeys } from './page.ts'
import type { Sight, Walk } from './reach.ts'

/** Tests beside plain equality. All that are given must hold. */
type Tests<Value, Ordered, Tree, Searched> = {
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
  (Tree extends true
    ? {
        /**
         * This record or any below it. So `parentId: { within: id }` finds everything below `id`, and
         * `unitId: { within: id }` what belongs to that unit or to any below it. A link to another
         * model also needs the grant `List<Model>` of that model.
         */
        readonly within?: NonNullable<Value>
      }
    : {}) &
  (Searched extends true
    ? {
        /**
         * This text anywhere in the field, 1 to 100 characters. A to Z match a to z, and every other
         * character only itself: `É` does not match `é`, and `%`, `_` and spaces mean themselves. An
         * empty field never matches. No index helps, so the database reads every record that the other
         * conditions leave.
         */
        readonly contains?: string
      }
    : {})

type Condition<Value, Ordered, Tree = false, Searched = false> =
  | Value
  | Tests<Value, Ordered, Tree, Searched>

type Types<F extends AnyField> = F['~types']
export type IsOrdered<F extends AnyField> = Types<F>['kind'] extends 'ordered'
  ? true
  : NonNullable<Types<F>['value']> extends number
    ? true
    : false
type IsSearched<F extends AnyField> = Types<F>['kind'] extends 'searched' ? true : false
/** An optional field can be empty, and `null` stands for that. */
type Comparable<F extends AnyField> =
  | Types<F>['value']
  | (true extends Types<F>['optional'] ? null : never)

export type ReadableKey<F extends Fields> = {
  [K in keyof F]: Types<F[K]>['access'] extends 'private' ? never : K
}[keyof F]

/** Whether this field is a link along which one record can be below another. */
type HasTree<Name extends string, F extends Fields, K extends keyof F> =
  K extends OwnLink<Name, F> ? true : Types<F[K]>['kind'] extends 'treeLink' ? true : false

/** What `where` takes: any field a caller may read, and every condition must hold. */
export type Filter<Name extends string, F extends Fields> = {
  readonly id?: Condition<PublicRecord<F, Name>['id'], false>
  readonly revision?: Condition<number, true>
  readonly createdAt?: Condition<Date, true>
  readonly updatedAt?: Condition<Date, true>
} & {
  readonly [K in ReadableKey<F>]?: Condition<
    Comparable<F[K]>,
    IsOrdered<F[K]>,
    HasTree<Name, F, K>,
    IsSearched<F[K]>
  >
}

/** What `orderBy` takes. The first field named counts most. */
export type Order<F extends Fields> = {
  readonly [K in ReadableKey<F> | 'id' | 'revision' | 'createdAt' | 'updatedAt']?: 'asc' | 'desc'
}

/** D1 refuses much larger statements: 100 bound values, or about 100 joined conditions. */
const maxValues = 90
const maxConditions = 50
/** For several filters in one statement. One on an empty field has no value to count, only text. */
const maxConditionsTogether = 100

const dialect = new SQLiteDialect()

type Pairs = ReadonlyArray<readonly [string, unknown]>

interface Filterable {
  readonly value: Schema.Codec<any>
  readonly ordered: boolean
  /** Whether it points into a tree. */
  readonly inTree?: boolean
  /** Whether it is text to look inside. */
  readonly searched?: boolean
}

const searchText = wholeText.check(Schema.isMinCodePoints(1), Schema.isMaxCodePoints(100))

const condition = (
  { value, ordered, inTree = false, searched = false }: Filterable,
  canBeEmpty: boolean,
): Schema.Codec<any> => {
  const comparable = canBeEmpty ? Schema.NullOr(value) : value
  const limit = Schema.optionalKey(value)
  const tests = {
    not: Schema.optionalKey(comparable),
    oneOf: Schema.optionalKey(Schema.Array(comparable)),
    ...(ordered ? { min: limit, max: limit } : {}),
    ...(inTree ? { within: limit } : {}),
    ...(searched ? { contains: Schema.optionalKey(searchText) } : {}),
  }
  const isGiven = Schema.makeFilter((given: object) => Object.keys(given).length > 0, {
    expected: `a value, or at least one of ${Object.keys(tests).join(', ')}`,
  })
  return Schema.Union([comparable, Schema.Struct(tests).check(isGiven)]) as never
}

/** Turns what callers pass to `where` and `orderBy` into SQL, for the fields they may read. */
export const prepareQuery = (
  readable: ReadonlyArray<readonly [string, AnyField]>,
  id: Schema.Codec<any>,
  own: Pick<Target, 'table' | 'access'>,
) => {
  const { table } = own
  const trees = new Map(
    readable.flatMap(([key, field]) => {
      const tree = treeOf(key, field, own)
      return tree ? [[key, tree] as const] : []
    }),
  )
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
          {
            value: field.type,
            ordered: isOrdered(field.settings.type),
            inTree: trees.has(key),
            searched: isSearched(field.settings.type),
          },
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

  // Not `like`, because D1 refuses a pattern over 50 bytes. `lower` changes only A to Z, so this must too.
  const contains = (column: any, text: string) =>
    sql`instr(lower(${column}), ${text.replace(/[A-Z]/g, (letter) => letter.toLowerCase())}) > 0`

  const valuesIn = (part: SQL) => dialect.sqlToQuery(part).params.length

  const matches = (sight: Sight, key: string, given: any): ReadonlyArray<SQL | undefined> => {
    const column = table[key]
    const tree = trees.get(key)
    const isTests = typeof given === 'object' && given !== null && !(given instanceof Date)
    if (!isTests) return [equals(column, given)]
    return [
      'not' in given ? differs(column, given.not) : undefined,
      'oneOf' in given ? oneOf(column, given.oneOf) : undefined,
      'min' in given ? gte(column, given.min) : undefined,
      'max' in given ? lte(column, given.max) : undefined,
      tree && 'within' in given
        ? sql`${column} in ${sight.below({ tree, id: given.within })}`
        : undefined,
      'contains' in given ? contains(column, given.contains) : undefined,
    ]
  }

  /** The parts of each filter, or a text when they are too many for one statement. */
  const partsOf = (sight: Sight, filters: ReadonlyArray<Pairs>, sortedBy: number) => {
    const all = filters.map((pairs) =>
      pairs.flatMap(([key, value]) => matches(sight, key, value)).filter((part) => part !== undefined),
    )
    const most = Math.max(0, ...all.map(({ length }) => length))
    if (most > maxConditions) return `This filter has ${most} conditions, more than the ${maxConditions} allowed.`
    const together = all.flat().length
    if (together > maxConditionsTogether) {
      return `These filters together have ${together} conditions, more than the ${maxConditionsTogether} allowed.`
    }
    const values = all.flat().reduce((total, part) => total + valuesIn(part), 2 * sortedBy)
    if (values <= maxValues) return all
    const sorting = sortedBy === 0 ? '' : ' Each field that sorts pages counts as two.'
    const what = filters.length === 1 ? 'This filter holds' : 'These filters together hold'
    return `${what} ${values} values, more than the ${maxValues} allowed.${sorting}`
  }

  /** Every `within` in these conditions. */
  const walksIn = (filters: Pairs): ReadonlyArray<Walk & { readonly tree: { readonly of: string | undefined } }> =>
    filters.flatMap(([key, given]) => {
      const tree = trees.get(key)
      if (!tree || typeof given !== 'object' || given === null || !('within' in given)) return []
      return [{ tree, id: given.within as string }]
    })

  return {
    walksIn,
    /** The other models whose tree these conditions follow. */
    treesIn: (filters: Pairs) => walksIn(filters).flatMap(({ tree: { of } }) => of ?? []),
    /** What decides who sees the records of this model, and those of every tree its conditions follow. */
    rules: [own.access, ...Array.from(trees.values(), ({ access }) => access)],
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
    matching: (sight: Sight, filter: Pairs, sortedBy = 0) => {
      const parts = partsOf(sight, [filter], sortedBy)
      return typeof parts === 'string' ? parts : and(...parts.flat())
    },
    /** The same for several filters in one statement, which share the values it can hold. */
    matchingEach: (sight: Sight, filters: ReadonlyArray<Pairs>) => {
      const parts = partsOf(sight, filters, 0)
      return typeof parts === 'string' ? parts : parts.map((all) => and(...all))
    },
    /** Records that are equal so far come oldest first. */
    sorting: (orders: ReadonlyArray<readonly [string, 'asc' | 'desc']>) =>
      sortKeys(orders).map(([key, way]) => (way === 'asc' ? asc(table[key]) : desc(table[key]))),
  }
}
