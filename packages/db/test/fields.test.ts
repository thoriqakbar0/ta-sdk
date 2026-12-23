import { AccessEvidence } from '@ta-sdk/core'
import {
  boolean,
  createTables,
  Database,
  date,
  datetime,
  email,
  inspect,
  integer,
  model,
  models,
  number,
  oneOf,
  text,
  url,
} from '@ta-sdk/db'
import { describe, expect, expectTypeOf, it } from '@effect/vitest'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import * as Schema from 'effect/Schema'
import { as, databases, tagOf } from './databases.fixture.test.ts'

const midnight = new Date('2026-01-01T00:00:00.000Z')

const Lead = model('Lead', {
  seats: integer.min(1).editable(),
  score: number.min(-1).max(1.5).default(0.1).editable(),
  born: date.nullable().editable(),
  seen: datetime.default(midnight).editable(),
  site: url.optional().editable(),
  stage: oneOf('lead', 'customer').default('lead').editable(),
  code: integer.nullable().optional().unique().editable(),
  closed: datetime.nullable().default(null),
}).actions({
  plan: { set: ['born', 'seen', 'code'] },
  reset: { set: { seen: midnight, born: null, stage: 'lead', closed: midnight } },
  win: {
    input: { on: date, at: datetime, worth: number.nullable() },
    *run(lead, { on, at, worth }) {
      return { stage: 'customer', born: on, seen: at, score: worth ?? lead.score, closed: null }
    },
  },
  delay: {
    set: ({ seen }) => {
      seen.setUTCFullYear(2030)
      return { seats: 9 }
    },
  },
  guess: { input: { as: text }, set: (_, input) => ({ stage: input.as as 'lead' }) },
})

const evidence = Layer.succeed(AccessEvidence, {
  resolve: () =>
    Effect.succeed({
      actor: { id: 'ana' },
      grants: new Set(Object.values(inspect(Lead).operations).map(({ grant }) => grant)),
    }),
})
const app = models('Sales', [Lead]).pipe(Layer.provide(evidence))

for (const [name, database] of databases) {
  const migrated = Layer.effectDiscard(Effect.orDie(createTables([Lead]))).pipe(
    Layer.provideMerge(database),
  )
  const slow = 30_000

  describe(name, () => {
    it.live(
      'keeps every value exactly through create, update, actions, find and list',
      () =>
        Effect.gen(function* () {
          /** A reply comes from the stored state, `find` and `list` from the row. They must agree. */
          const same = Effect.fn(function* (lead: Effect.Success<ReturnType<typeof Lead.find>>) {
            expect(yield* Lead.find(lead.id)).toEqual(lead)
            expect(yield* Lead.list()).toEqual([lead])
          })
          const created = yield* Lead.create({ seats: 1, born: null })
          const { id, createdAt, updatedAt, ...rest } = created
          expect(rest).toEqual({
            revision: 1,
            seats: 1,
            score: 0.1,
            born: null,
            seen: midnight,
            stage: 'lead',
            code: null,
          })
          yield* same(created)

          const filled = {
            seats: Number.MAX_SAFE_INTEGER,
            score: 5e-324,
            born: '2024-02-29',
            seen: new Date(-1),
            site: 'https://example.com/a b?q=é'.replace(' ', '%20'),
            stage: 'customer',
            code: -7,
          } as const
          const updated = yield* Lead.update(created, filled)
          expect(updated).toMatchObject(filled)
          yield* same(updated)

          const zeroed = yield* Lead.update(updated, { code: -0, score: -0 })
          yield* same(zeroed)
          const won0 = yield* zeroed.win({ on: '2026-12-23', at: midnight, worth: -0 })
          expect([zeroed.code, zeroed.score, won0.score].map((n) => Object.is(n, 0))).toEqual([true, true, true])
          const filledAgain = yield* Lead.update(won0, filled)
          // Left out stays, null clears.
          const cleared = yield* filledAgain.plan({ born: null, seen: new Date(8.64e15) })
          expect(cleared).toMatchObject({ born: null, seen: new Date(8.64e15), code: -7 })
          yield* same(cleared)
          const emptied = yield* Lead.update(cleared, { code: null })
          expect(emptied.code).toBeNull()
          yield* same(emptied)

          const at = new Date('2026-12-23T10:11:12.013Z')
          const won = yield* emptied.win({ on: '2026-12-23', at, worth: null })
          expect(won).toMatchObject({ stage: 'customer', born: '2026-12-23', seen: at, score: 5e-324 })
          yield* same(won)
          // A function that changes the `Date` it was given does not change the record.
          const delayed = yield* won.delay()
          expect(delayed).toMatchObject({ seats: 9, seen: at })
          yield* same(delayed)
          const reset = yield* delayed.reset()
          expect(reset).toMatchObject({ stage: 'lead', born: null, seen: midnight })
          yield* same(reset)
          const { drizzle } = yield* Database
          const rows = yield* drizzle.select().from(Lead.definition.table)
          expect(rows).toMatchObject([{ closed: midnight }])
        }).pipe(as('ana'), Effect.provide(app), Effect.provide(migrated)),
      slow,
    )

    it.live(
      'refuses bad values, and writes nothing',
      () =>
        Effect.gen(function* () {
          const good = { seats: 1, born: null }
          const lead = yield* Lead.create(good)
          const bad: Record<string, Array<unknown>> = {
            seats: [0, 1.5, NaN, Infinity, 2 ** 53, '1', null],
            score: [1.6, -1.1, NaN, -Infinity, '1', null],
            born: ['2026-02-29', '2026-13-01', '2026-1-1', '2026-01-01T00:00:00Z', '', midnight],
            seen: [new Date(NaN), '2026-01-01T00:00:00.000Z', 0, null],
            site: ['example.com', 'javascript:alert(1)', 'https://', null],
            stage: ['Lead', 'inactive', '', null],
            code: [1.5, '1'],
          }
          // Browsers trim these without a word, so what is stored would differ from what opens.
          bad['site']?.push(' https://a.io', 'https://a.io\n', 'https:///evil.com')
          bad['site']?.push('https://a.io\\b', 'https://exa\u00admple.com', 'https://a\u200b.io')
          for (const [field, values] of Object.entries(bad)) {
            for (const value of values) {
              const input = { [field]: value } as object
              const failed = yield* Effect.flip(Lead.create({ ...good, ...input }))
              expect(failed, `${field} ${String(value)}`).toMatchObject({ _tag: 'InvalidInput' })
              expect(String((failed as { issue?: string }).issue)).toContain(field)
              expect(yield* tagOf(Lead.update(lead, input))).toBe('InvalidInput')
            }
          }
          expect(yield* tagOf(Lead.create({ seats: 1 } as typeof good))).toBe('InvalidInput')
          const win = { on: '2026-02-30', at: midnight, worth: 1 }
          expect(yield* tagOf(lead.win(win))).toBe('InvalidInput')
          expect(yield* tagOf(lead.guess({ as: 'inactive' }))).toBe('InvalidChange')
          expect(yield* Lead.list()).toEqual([lead])
        }).pipe(as('ana'), Effect.provide(app), Effect.provide(migrated)),
      slow,
    )

    it.live(
      'lets many records leave a unique field empty, and only one hold a value',
      () =>
        Effect.gen(function* () {
          yield* Lead.create({ seats: 1, born: null })
          const second = yield* Lead.create({ seats: 1, born: null, code: null })
          const third = yield* Lead.create({ seats: 1, born: null, code: 7 })
          expect(yield* tagOf(Lead.update(second, { code: 7 }))).toBe('NotUnique')
          yield* Lead.update(third, { code: null })
          yield* Lead.update(second, { code: 7 })
          expect((yield* Lead.list()).map(({ code }) => code).sort()).toEqual([7, null, null])
        }).pipe(as('ana'), Effect.provide(app), Effect.provide(migrated)),
      slow,
    )
  })
}

it('infers what callers send and read', () => {
  type Input = Parameters<typeof Lead.create>[0]
  expectTypeOf<Input>().toEqualTypeOf<{
    readonly seats: number
    readonly score?: number
    readonly born: string | null
    readonly seen?: Date
    readonly site?: string
    readonly stage?: 'lead' | 'customer'
    readonly code?: number | null
  }>()
  expectTypeOf<Parameters<typeof Lead.update>[1]>().toEqualTypeOf<Partial<Input>>()
  type Found = Effect.Success<ReturnType<typeof Lead.find>>
  expectTypeOf<Pick<Found, 'born' | 'seen' | 'site' | 'stage' | 'code'>>().toEqualTypeOf<{
    readonly born: string | null
    readonly seen: Date
    readonly site?: string
    readonly stage: 'lead' | 'customer'
    readonly code: number | null
  }>()
  expectTypeOf<Parameters<Found['plan']>[0]>().toEqualTypeOf<{
    readonly born: string | null
    readonly seen: Date
    readonly code?: number | null
  }>()
  // @ts-expect-error 'lost' is not a stage
  Lead.actions({ lose: { set: () => ({ stage: 'lost' }) } })
  // @ts-expect-error 'lost' is not a stage
  Lead.actions({ lose: { run: () => Effect.succeed({ stage: 'lost' }) } })
  Lead.actions({ keep: { run: () => Effect.succeed({ stage: 'customer' }) } })
  Lead.actions({ keep: { set: ({ seats }) => ({ stage: seats > 1 ? 'customer' : 'lead' }) } })

  /** Only text and numbers have limits. Never called, because only the types refuse these. */
  const noLimits = () => [
    // @ts-expect-error
    date.min(1),
    // @ts-expect-error
    datetime.max(1),
    // @ts-expect-error
    boolean.min(1),
    // @ts-expect-error
    oneOf('a').max(1),
  ]
  expectTypeOf(noLimits).toBeFunction()
})

it('counts an emoji as one character', () => {
  const allows = (field: { readonly schema: Schema.Codec<string> }) => Schema.is(field.schema)
  expect(['😀', 'é', 'ab', '😀😀'].map(allows(text.max(1)))).toEqual([true, true, false, false])
  expect(['😀', 'ab', '😀😀'].map(allows(text.min(2)))).toEqual([false, true, true])
})

it('refuses declarations that cannot work', () => {
  expect(() => integer.default(1.5)).toThrow('does not allow its default')
  expect(() => integer.default(1).min(2)).toThrow('does not allow its default')
  expect(() => date.default('2026-02-30')).toThrow('a real day')
  expect(() => url.default('example.com')).toThrow('https://example.com')
  expect(() => datetime.default(new Date(NaN))).toThrow('default')
  // @ts-expect-error not one of the choices
  expect(() => Lead.actions({ lose: { set: { stage: 'lost' } } })).toThrow('stage')
  // @ts-expect-error not one of the choices
  expect(() => oneOf('a').default('b')).toThrow('default')
  // @ts-expect-error the field is not nullable
  expect(() => text.default(null)).toThrow('default')
  // @ts-expect-error no choices
  expect(() => oneOf()).toThrow('at least one choice')
  expect(() => oneOf('a', 'a')).toThrow('each choice once')

  expect(() => number.min(2).max(1)).toThrow('No number fits')
  expect(() => text.nullable().max(2).min(3)).toThrow('No text fits')
  expect(() => integer.min(0.5)).toThrow('a whole number')
  expect(() => number.max(NaN)).toThrow('finite')
  expect(() => text.max(-1)).toThrow('characters')
  const start = new Date(midnight)
  const field = datetime.default(start)
  start.setFullYear(1999)
  expect(field.settings.default).toEqual(midnight)
  expect(email.min(6).settings.min).toBe(6)
  expect(Object.is(number.default(-0).settings.default, 0)).toBe(true)
})
