import * as Domain from '@alchemy.run/domain'
import { expect, expectTypeOf, it } from '@effect/vitest'
import * as Cause from 'effect/Cause'
import * as Effect from 'effect/Effect'
import * as Exit from 'effect/Exit'
import * as Layer from 'effect/Layer'
import * as Schema from 'effect/Schema'
import { disclose, error, publicError, publicMessageOf } from '@ta-sdk/core'

const DealNotOpen = error('DealNotOpen', 'This deal is closed.')
const InsufficientStock = error('InsufficientStock', {
  message: 'Insufficient stock.',
  fields: { available: Schema.Int, requested: Schema.Int },
})
const ProviderDown = error('ProviderDown')
const ProviderRefused = error('ProviderRefused', { fields: { reason: Schema.String } })

const generic = { message: 'Something went wrong.' }

class StockReserved extends Domain.Event('StockReserved', { quantity: Schema.Int }) {}

class ReserveStock extends Domain.Command('ReserveStock', {
  input: { itemId: Schema.String, quantity: Schema.Int },
  events: [StockReserved],
  rejects: [DealNotOpen.schema, InsufficientStock.schema, ProviderDown.schema],
}) {}

class Item extends Domain.Aggregate('Item', {
  id: Schema.String,
  state: Schema.Struct({ available: Schema.Int }),
  initial: { available: 3 },
  commands: [ReserveStock],
  keyOf: (command) => command.itemId,
  decide: {
    ReserveStock: Effect.fn(function* ({ available }, { itemId, quantity }) {
      if (itemId === 'closed') return yield* DealNotOpen()
      if (itemId === 'offline') return yield* ProviderDown()
      if (quantity > available) {
        return yield* InsufficientStock({ available, requested: quantity })
      }
      return [new StockReserved({ quantity })]
    }),
  },
  evolve: {
    StockReserved: ({ available }, { quantity }) => ({ available: available - quantity }),
  },
}) {}

class Stock extends Domain.Model('Stock', { aggregates: [Item] }) {}
class StockApi extends Domain.Api('StockApi', { model: Stock, commands: ['ReserveStock'] }) {}

it.live('passes through a Domain command with its fields, and shows callers only the message', () =>
  Effect.gen(function* () {
    const stock = yield* StockApi.clientInProcess
    const refuse = (itemId: string) =>
      stock.ReserveStock({ itemId, quantity: 5 }).pipe(Effect.flip)

    const short = yield* refuse('i1')
    expect(short).toBeInstanceOf(InsufficientStock.schema)
    expect(short).toMatchObject({ _tag: 'InsufficientStock', available: 3, requested: 5 })
    expect(publicError(short)).toEqual({ code: 'InsufficientStock', message: 'Insufficient stock.' })

    expect(publicError(yield* refuse('closed'))).toEqual({
      code: 'DealNotOpen',
      message: 'This deal is closed.',
    })

    const offline = yield* refuse('offline')
    expect(offline._tag).toBe('ProviderDown')
    expect(publicError(offline)).toEqual(generic)
  }).pipe(
    Effect.scoped,
    Effect.provide(Stock.layer(Layer.empty).pipe(Layer.provide(Domain.InMemory))),
  ),
)

it.effect('gives the generic view of anything without a declared public message', () =>
  Effect.gen(function* () {
    const refused = yield* ProviderRefused({ reason: 'card 4242' }).pipe(Effect.flip)
    expect(refused.reason).toBe('card 4242')
    const lookalike = { _tag: 'DealNotOpen', message: 'secret', code: 'DealNotOpen' }
    for (const failure of [refused, new Error('secret'), lookalike, 'secret', null, undefined]) {
      expect(publicError(failure)).toEqual(generic)
    }
  }),
)

it.effect('says what to do next, and shows a field only when the class says so', () =>
  Effect.gen(function* () {
    const Late = error('Late', { message: 'Too late.', next: 'Book again.', fields: { by: Schema.Int } })
    expect(publicError(yield* Late({ by: 5 }).pipe(Effect.flip))).toEqual({
      code: 'Late',
      message: 'Too late.',
      next: 'Book again.',
    })

    class Refused extends Schema.TaggedError<Refused>()('Refused', {
      shown: Schema.String,
      hidden: Schema.String,
    }) {}
    const refused = new Refused({ shown: 'size', hidden: 'secret' })
    expect(publicError(refused)).toEqual(generic)
    expect(publicMessageOf(Refused)).toBeUndefined()
    disclose(Refused, { message: 'Refused.', detail: ({ shown }) => shown })
    expect(publicError(refused)).toEqual({ code: 'Refused', message: 'Refused.', detail: 'size' })
    expect(publicMessageOf(Refused)).toBe('Refused.')
  }),
)

it.effect('treats values that do not fit the fields as a defect', () =>
  Effect.gen(function* () {
    const exit = yield* InsufficientStock({ available: 1.5, requested: 2 }).pipe(Effect.exit)
    expect(Exit.isFailure(exit) && Cause.hasDies(exit.cause)).toBe(true)
    expect(Exit.isFailure(exit) && Cause.hasFails(exit.cause)).toBe(false)
  }),
)

it('refuses a field that would replace the code', () => {
  // @ts-expect-error `_tag` holds the code
  expect(() => error('Broken', { fields: { _tag: Schema.String } })).toThrow('_tag')
})

it('refuses an empty public message', () => {
  expect(() => error('Broken', '')).toThrow('empty message')
  expect(() => error('Broken', { message: ' ' })).toThrow('empty message')
  expect(() => error('Broken', { message: 'No.', next: '' })).toThrow('next step')
  expect(() => error('Broken', { next: 'Wait.' })).toThrow('no message')
})

it('infers the values it takes and the failure it gives', () => {
  type Stock = { readonly available: number; readonly requested: number }
  expectTypeOf(DealNotOpen).parameters.toEqualTypeOf<[]>()
  expectTypeOf(InsufficientStock).parameters.toEqualTypeOf<[values: Stock]>()

  const program = Effect.gen(function* () {
    if (Math.random() > 0.5) return yield* DealNotOpen()
    return yield* InsufficientStock({ available: 1, requested: 2 })
  })
  type Failure = Effect.Error<typeof program>
  expectTypeOf<Failure['_tag']>().toEqualTypeOf<'DealNotOpen' | 'InsufficientStock'>()
  expectTypeOf<Extract<Failure, { _tag: 'InsufficientStock' }>>().toExtend<Stock>()
  expectTypeOf(program.pipe(Effect.catchTag('InsufficientStock', (e) => Effect.succeed(e.available))))
    .toEqualTypeOf<Effect.Effect<number, InstanceType<typeof DealNotOpen.schema>>>()

  // The shape `@ta-sdk/db` needs to accept `errors: [DealNotOpen]`.
  expectTypeOf([DealNotOpen, InsufficientStock]).toExtend<
    ReadonlyArray<{ readonly schema: Domain.Rejection.Any }>
  >()

  // @ts-expect-error the fields are required
  InsufficientStock()
  // @ts-expect-error a field has the wrong type
  InsufficientStock({ available: 'one', requested: 2 })
  // @ts-expect-error it declares no fields
  DealNotOpen({ reason: 'late' })
})
