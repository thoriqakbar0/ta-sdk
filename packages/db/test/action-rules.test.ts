import { AccessEvidence, CurrentActor, error, publicError } from '@ta-sdk/core'
import { boolean, Conflict, createTables, InvalidInput, model, models, text } from '@ta-sdk/db'
import { describe, expect, expectTypeOf, it } from '@effect/vitest'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import * as Schema from 'effect/Schema'
import { as, databases, tagOf } from './databases.fixture.test.ts'

const DealNotOpen = error('DealNotOpen', {
  message: 'This deal is closed.',
  fields: { stage: Schema.String },
})
/** Made with Effect itself, which `errors` accepts too. */
class NotOwner extends Schema.TaggedError<NotOwner>()('NotOwner', {}) {}

const Deal = model('Deal', {
  title: text.min(2).max(12).editable(),
  note: text.optional().editable(),
  stage: text.default('open').readonly(),
  owner: text.default('ana').readonly(),
  secret: text.max(3).default('no'),
}).actions({
  win: {
    errors: [DealNotOpen],
    *run(deal) {
      if (deal.stage !== 'open') return yield* DealNotOpen({ stage: deal.stage })
      return { stage: 'won' }
    },
  },
  lose: {
    errors: [DealNotOpen],
    run: (deal) =>
      deal.stage === 'open'
        ? Effect.succeed({ stage: 'lost' })
        : DealNotOpen({ stage: deal.stage }),
  },
  give: {
    input: { to: text.min(2), because: text.optional() },
    errors: [NotOwner],
    *run(deal, { to, because }) {
      const actor = yield* CurrentActor
      if (deal.owner !== actor.id) return yield* new NotOwner()
      return { owner: to, note: because }
    },
  },
  tidy: { input: ['title'], set: (_, { title }) => ({ title: title.trim() }) },
  repeat: {
    input: Schema.Struct({ times: Schema.NumberFromString.check(Schema.isInt()) }),
    set: (deal, { times }) => ({ title: deal.title.repeat(times) }),
  },
  leak: { run: () => Effect.succeed({ secret: 'far too long' }) },
})

const all = ['Create', 'Find', 'Win', 'Lose', 'Give', 'Tidy', 'Repeat', 'Leak']
const evidence = Layer.succeed(AccessEvidence, {
  resolve: (headers) =>
    Effect.succeed({
      actor: { id: headers['x-actor'] ?? '', scope: 'w1' },
      grants: new Set(headers['x-actor'] === 'eve' ? ['FindDeal'] : all.map((verb) => `${verb}Deal`)),
    }),
})
const app = models('Sales', [Deal]).pipe(Layer.provide(evidence))

for (const [name, database] of databases) {
  const migrated = Layer.effectDiscard(Effect.orDie(createTables([Deal]))).pipe(
    Layer.provideMerge(database),
  )
  const slow = 30_000

  describe(name, () => {
    it.live(
      'runs a rule against the current record, and fails with its own error',
      () =>
        Effect.gen(function* () {
          const deal = yield* Deal.create({ title: 'New site' })
          expect(yield* tagOf(deal.win().pipe(as('eve')))).toBe('AccessDenied')
          const won = yield* deal.win()
          expect(won).toMatchObject({ stage: 'won', revision: 2 })
          for (const again of [won.win(), won.lose()]) {
            const refused = yield* Effect.flip(again)
            expect(refused).toBeInstanceOf(DealNotOpen.schema)
            expect(refused).toMatchObject({ stage: 'won' })
            expect(publicError(refused)).toEqual({
              code: 'DealNotOpen',
              message: 'This deal is closed.',
            })
          }
          // The old copy still says open. The rule must not run on it.
          expect(yield* tagOf(deal.lose())).toBe('Conflict')
          expect(yield* Deal.find(deal.id)).toEqual(won)

          const other = yield* Deal.create({ title: 'Logo' })
          expect(yield* other.lose()).toMatchObject({ stage: 'lost', revision: 2 })
        }).pipe(as('ana'), Effect.provide(app), Effect.provide(migrated)),
      slow,
    )

    it.live(
      'checks input before the handler and values after it',
      () =>
        Effect.gen(function* () {
          const deal = yield* Deal.create({ title: 'Site' })
          const give = deal.give as (input?: unknown) => ReturnType<typeof deal.give>
          for (const bad of [undefined, {}, { to: 'b' }, { to: 'ben', stage: 'won' }, { to: 1 }]) {
            expect(yield* tagOf(give(bad))).toBe('InvalidInput')
          }
          expect(yield* tagOf(deal.repeat({ times: '1.5' }))).toBe('InvalidInput')
          expect(yield* tagOf(deal.repeat({ times: '9' }))).toBe('InvalidChange')
          const leaked = yield* Effect.flip(deal.leak())
          expect(leaked).toMatchObject({ _tag: 'InvalidChange', action: 'leak' })
          expect(JSON.stringify(leaked)).not.toMatch(/far too long|secret/)
          expect(yield* Deal.find(deal.id)).toEqual(deal)

          const given = yield* deal.give({ to: 'ben', because: 'holiday' })
          expect(given).toMatchObject({ owner: 'ben', note: 'holiday', revision: 2 })
          expect(yield* tagOf(given.give({ to: 'kim' }))).toBe('NotOwner')
          const back = yield* given.give({ to: 'ana' }).pipe(as('ben'))
          expect(back).toMatchObject({ owner: 'ana', note: 'holiday' })
          const tidied = yield* back.tidy({ title: ' Shop ' })
          expect(tidied).toMatchObject({ title: 'Shop', owner: 'ana', revision: 4 })
          expect(yield* tidied.repeat({ times: '2' })).toMatchObject({ title: 'ShopShop' })
        }).pipe(as('ana'), Effect.provide(app), Effect.provide(migrated)),
      slow,
    )
  })
}

const Base = model('Base', { done: boolean.default(false).readonly(), title: text.editable() })

it.live('treats an error missing from `errors` as a bug, and changes nothing', () => {
  const Loose = Base.actions({
    // @ts-expect-error NotOwner is not listed
    close: { run: () => Effect.fail(new NotOwner()) },
    // @ts-expect-error DealNotOpen is not listed
    reopen: { errors: [NotOwner], run: () => DealNotOpen({ stage: 'won' }) },
    // @ts-expect-error not an Effect
    skip: { run: () => ({ done: true }) },
    // @ts-expect-error a function result must be the new values
    wait: { set: async () => ({ done: true }) },
  })
  const grants = new Set(['CreateBase', 'FindBase', 'CloseBase', 'ReopenBase', 'SkipBase', 'WaitBase'])
  const loose = models('Loose', [Loose]).pipe(
    Layer.provide(
      Layer.succeed(AccessEvidence, {
        resolve: () => Effect.succeed({ actor: { id: 'ana' }, grants }),
      }),
    ),
  )
  return Effect.gen(function* () {
    const record = (yield* Loose.create({ title: 'x' })) as any
    for (const action of ['close', 'reopen', 'skip', 'wait']) {
      const exit = yield* Effect.exit(record[action]() as Effect.Effect<unknown, unknown>)
      expect(exit._tag).toBe('Failure')
      expect(String((exit as any).cause)).not.toContain('Fail(')
    }
    expect(yield* Loose.find(record.id)).toEqual(record)
  }).pipe(
    Effect.provide(loose),
    Effect.provide(Layer.effectDiscard(Effect.orDie(createTables([Loose])))),
    Effect.provide(databases[0]![1]),
  )
})

it('infers input, record and failures', () => {
  type Found = Effect.Success<ReturnType<typeof Deal.find>>
  expectTypeOf<Parameters<Found['win']>>().toEqualTypeOf<[]>()
  expectTypeOf<Parameters<Found['give']>>().toEqualTypeOf<
    [input: { readonly to: string; readonly because?: string }]
  >()
  expectTypeOf<Parameters<Found['repeat']>>().toEqualTypeOf<[input: { readonly times: string }]>()
  type Fails<K extends 'win' | 'give' | 'tidy'> = Effect.Error<ReturnType<Found[K]>>
  type NotOpen = InstanceType<typeof DealNotOpen.schema>
  expectTypeOf<Extract<Fails<'win'>, { _tag: 'DealNotOpen' }>>().toEqualTypeOf<NotOpen>()
  expectTypeOf<Extract<Fails<'give'>, { _tag: 'NotOwner' }>>().toEqualTypeOf<NotOwner>()
  expectTypeOf<Extract<Fails<'tidy'>, { _tag: 'DealNotOpen' }>>().toEqualTypeOf<never>()
  expectTypeOf<Conflict | InvalidInput>().toExtend<Fails<'win'>>()
})

it('refuses rules that cannot work, in types and when declared', () => {
  const run = () => Effect.succeed({ done: true })
  // @ts-expect-error both
  expect(() => Base.actions({ close: { set: { done: true }, run } })).toThrow('not both')
  // @ts-expect-error a set cannot fail
  expect(() => Base.actions({ close: { set: () => ({}), errors: [NotOwner] } })).toThrow('errors')
  // @ts-expect-error nothing reads this input
  expect(() => Base.actions({ close: { set: { done: true }, input: ['title'] } })).toThrow('input')
  expect(() => Base.actions({ close: { input: ['titel'], run } })).toThrow('lacks')
  expect(() => Base.actions({ close: { input: {}, run } })).toThrow('empty `input`')
  expect(() => Base.actions({ close: { input: { by: text.default('x') }, run } })).toThrow('ignored')
  expect(() => Base.actions({ close: { errors: [Conflict], run } })).toThrow('Conflict')
  expect(() => Base.actions({ close: { errors: [NotOwner, NotOwner], run } })).toThrow('NotOwner')
  expect(() => Base.actions({ close: { errors: [error('Conflict')], run } })).toThrow('Conflict')
  class Renamed extends Schema.TaggedError<Renamed>('app/Renamed')('Conflict', {}) {}
  expect(() => Base.actions({ close: { errors: [Renamed], run } })).toThrow('Conflict')
  const second = error('NotOwner')
  const both = { close: { errors: [NotOwner], run }, open: { errors: [second], run } }
  expect(() => Base.actions(both)).toThrow('Base.open lists a second error named NotOwner')
  Base.actions({ close: { errors: [NotOwner], run }, open: { errors: [NotOwner], run } })

  // @ts-expect-error not an Effect
  Base.actions({ close: { run: () => ({ done: true }) } })
  // @ts-expect-error a promise is not an Effect
  Base.actions({ close: { run: async () => ({ done: true }) } })
  // @ts-expect-error an async generator is not a generator of Effects
  Base.actions({ close: { async *run() { return { done: true } } } })
  // @ts-expect-error one branch is not an Effect
  Base.actions({ close: { run: ({ done }) => (done ? Effect.succeed({}) : { done: true }) } })
  // @ts-expect-error the model has no such field
  Base.actions({ close: { run: () => Effect.succeed({ closed: true }) } })
  // @ts-expect-error `note` is not in the input
  Base.actions({ close: { input: ['title'], set: (_, { note }) => ({ title: note }) } })
})
