import { addDays, askingTogether, sumQuestion, type Asked, type Question } from '@ta-sdk/interface/parts'
import { AccessEvidence } from '@ta-sdk/core'
import { createTables, date, expose, integer, model, models, oneOf, text } from '@ta-sdk/db'
import { SQLite } from '@ta-sdk/db/sqlite'
import { client } from '@ta-sdk/rpc/client'
import { api } from '@ta-sdk/rpc/http'
import { Effect, Layer } from 'effect'
import { afterEach, beforeEach, expect, it } from 'vitest'

const weeksOfYear = Array.from({ length: 53 }, (_, week) => {
  const first = addDays('2026-06-01', 7 * (week - 26))
  return { first, last: addDays(first, 6) }
})

const Trip = model('Trip', {
  title: text.editable(),
  stage: oneOf('open', 'won', 'lost').editable(),
  price: integer.nullable().default(null).editable(),
  startsOn: date.editable(),
})
const Api = api('Trips', [expose(Trip, ['create', 'aggregate'])])
const grants = new Set(Trip.definition.operations)
const evidence = Layer.succeed(AccessEvidence, {
  resolve: () => Effect.succeed({ actor: { id: 'ana', scope: 'team' }, grants }),
})
const App = models('Trips', [Trip]).pipe(
  Layer.provide(evidence),
  Layer.provideMerge(Layer.effectDiscard(createTables([Trip]))),
  Layer.provide(SQLite.layer({ filename: ':memory:' })),
)

/** An empty app, so the real limits of the API hold here too. */
const start = () => {
  const { fetch, dispose } = Api.serve(App)
  const trips = client<typeof Api>('http://trips.example', { fetch })
  const calls: Array<{ where: object; aggregates: Record<string, Asked> }> = []
  const requests: Promise<unknown>[] = []
  const counted = (input: any) => {
    calls.push(input)
    const request = trips.AggregateTrip(input)
    requests.push(request)
    return request as Promise<any>
  }
  const ask = askingTogether(Object.assign(counted, { operation: 'AggregateTrip' }))
  const close = async () => {
    // A failed batch can reject while its other requests are still running.
    await Promise.allSettled(requests)
    await dispose()
  }
  return { trips, ask, calls, close }
}
let now: ReturnType<typeof start>
beforeEach(() => {
  now = start()
})
afterEach(() => now.close())

const add = (stage: 'open' | 'won' | 'lost', price: number | null, startsOn = '2026-06-01') =>
  now.trips.CreateTrip({ title: 'Trip', stage, price, startsOn })
const count = (where: Asked['where']): Question[number] => [{ kind: 'count', where }]
const price = { name: 'price', type: 'integer', nullable: true } as const
const sizes = () => now.calls.map(({ aggregates }) => Object.keys(aggregates).length)

it('asks everything of one moment in one call, and the same number once', async () => {
  await Promise.all([add('won', 700), add('won', null), add('open', 50)])
  const byStage = [{ stage: 'open' }, { stage: 'won' }, { stage: 'lost' }]
  const answers = await Promise.all([
    now.ask([count({}), ...byStage.map(count)]),
    now.ask([count({}), count({ stage: 'won' })]),
    now.ask(sumQuestion(price, {}, byStage)),
  ])
  expect(answers).toEqual([
    [[3], [1], [2], [0]],
    [[3], [2]],
    [[3, 2], [1, 50], [2, 700], [0, 0]],
  ])
  expect(sizes()).toEqual([8])
  await now.ask([count({})])
  expect(sizes()).toEqual([8, 1])
})

it('says once what all numbers of a call have in common', async () => {
  await Promise.all([add('won', 700), add('open', 50)])
  const inWon = [{ stage: 'won', price: { min: 1 } }, { stage: 'won', price: { min: 900 } }]
  expect(await now.ask(inWon.map(count))).toEqual([[1], [0]])
  expect(now.calls[0]!.where).toEqual({ stage: 'won' })
  // A condition that only some have stays with those.
  expect(await now.ask([count({ stage: 'won' }), count({})])).toEqual([[1], [2]])
  expect(now.calls[1]!.where).toEqual({})
})

it('takes a year of weeks in as few calls as the API allows', async () => {
  const weeks = weeksOfYear.map(({ first, last }) => ({ min: first, max: last }))
  expect(weeks).toHaveLength(53)
  await Promise.all(weeks.map(({ min }) => add('open', 5, min)))
  const inWeeks = weeks.map((startsOn) => count({ startsOn }))
  expect(await now.ask(inWeeks)).toEqual(weeks.map(() => [1]))
  expect(sizes()).toEqual([40, 13])

  // With a price from and to as well, the values run out before the numbers do.
  const priced = weeks.map((startsOn, at) => count({ startsOn, price: { min: 1, max: 10 + at } }))
  expect(await now.ask(priced)).toEqual(weeks.map(() => [1]))
  expect(sizes().slice(2)).toEqual([22, 22, 9])

  // Nothing is a condition without a value, so here the conditions run out first.
  const unpriced = weeks.map((startsOn) => count({ startsOn, price: null }))
  const others = weeks.map((startsOn, at) => count({ startsOn, price: at + 1 }))
  expect(await now.ask([...unpriced, ...others])).toEqual([
    ...weeks.map(() => [0]),
    ...weeks.map((_, at) => [at === 4 ? 1 : 0]),
  ])
})

it('keeps a sum in the call that counts its records', async () => {
  const parts = weeksOfYear.map(({ first, last }) => ({
    startsOn: { min: first, max: last },
  }))
  const question = sumQuestion(price, {}, parts)
  expect(await now.ask(question)).toEqual([[0, 0], ...parts.map(() => [0, 0])])
  for (const { aggregates } of now.calls) {
    const asked = Object.values(aggregates)
    const counted = asked.filter(({ kind }) => kind === 'count').map(({ where }) => where)
    const summed = asked.filter(({ kind }) => kind === 'sum').map(({ where }) => where)
    for (const where of summed) expect(counted).toContainEqual(where)
  }
  expect(now.calls.length).toBeLessThanOrEqual(4)
})

it('still counts when a sum is too large to add up', async () => {
  await Promise.all([add('won', Number.MAX_SAFE_INTEGER), add('won', Number.MAX_SAFE_INTEGER)])
  const [counted, summed] = await Promise.allSettled([
    now.ask([count({ stage: 'won' })]),
    now.ask(sumQuestion(price, {}, [{ stage: 'won' }])),
  ])
  expect(counted).toEqual({ status: 'fulfilled', value: [[2]] })
  expect(summed).toMatchObject({ status: 'rejected', reason: { code: 'SumTooLarge' } })
})

it('lets only the part with a filter that does not fit fail', async () => {
  await add('won', 700)
  const [right, wrong, other] = await Promise.allSettled([
    now.ask([count({})]),
    now.ask([count({}), count({ stage: 'nowhere' })]),
    now.ask([count({ stage: 'won' })]),
  ])
  expect(right).toEqual({ status: 'fulfilled', value: [[1]] })
  expect(wrong).toMatchObject({ status: 'rejected', reason: { code: 'InvalidInput' } })
  expect(other).toEqual({ status: 'fulfilled', value: [[1]] })
  // All together, and then each by itself, once.
  expect(sizes()).toEqual([3, 1, 2, 1])
})

const manyParts = Array.from({ length: 45 }, (_, at) => ({ title: `Trip ${at}` }))

it('does not ask again for a chart that was too large for one call', async () => {
  await Promise.all([add('won', Number.MAX_SAFE_INTEGER), add('won', Number.MAX_SAFE_INTEGER)])
  const parts = [{ stage: 'won' }, ...manyParts]
  await expect(now.ask(sumQuestion(price, {}, parts))).rejects.toMatchObject({ code: 'SumTooLarge' })
  expect(sizes()).toEqual([40, 40, 14])
})

it('keeps a chart that was too large for one call away from the mistakes of others', async () => {
  const [many, wrong] = await Promise.allSettled([
    now.ask(manyParts.map(count)),
    now.ask([count({ stage: 'nowhere' })]),
  ])
  expect(many).toEqual({ status: 'fulfilled', value: manyParts.map(() => [0]) })
  expect(wrong.status).toBe('rejected')
  expect(sizes()).toEqual([40, 5, 1])
})

it('reads an answer that is no number as a mistake, and never as 0', async () => {
  const ask = askingTogether(Object.assign(async () => ({}), { operation: 'AggregateTrip' }))
  await expect(ask([count({})])).rejects.toThrow('came back as undefined.')
})
