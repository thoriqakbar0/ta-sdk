import { AccessEvidence, CurrentActor, RequestHeaders } from '@ta-sdk/core'
import { createTables, Database, expose, model, models, Operations, text } from '@ta-sdk/db'
import { SQLite } from '@ta-sdk/db/sqlite'
import { expect, it } from '@effect/vitest'
import * as Context from 'effect/Context'
import * as Deferred from 'effect/Deferred'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import * as ManagedRuntime from 'effect/ManagedRuntime'
import * as RpcClient from 'effect/rpc/RpcClient'
import * as Stream from 'effect/Stream'
import { as, tagOf } from './databases.fixture.test.ts'

// An app may be built while somebody's request runs. What that request says about its caller
// must not stay behind for the calls of others.

/** Where an app of its own could keep who is logged in. */
const Session = Context.Reference<string | undefined>('test/Session', { defaultValue: () => undefined })

const Note = model('Note', { body: text.editable(), by: text.default('nobody').readonly() }).actions({
  sign: {
    *run() {
      return { by: `${(yield* RequestHeaders)['x-actor']}, session of ${yield* Session}` }
    },
  },
})

const App = models('Notes', [Note]).pipe(
  Layer.provide(
    Layer.succeed(AccessEvidence, {
      resolve: (headers) =>
        Effect.map(Session, (session) => {
          const id = headers['x-actor'] ?? session
          return id === undefined ? undefined : { actor: { id }, grants: new Set(Note.definition.operations) }
        }),
    }),
  ),
)
const migrated = Layer.effectDiscard(Effect.orDie(createTables([Note]))).pipe(
  Layer.provideMerge(Layer.orDie(SQLite.layer({ filename: ':memory:' }))),
)
const app = App.pipe(Layer.provide(migrated))

type InRequest = <A, E, R>(effect: Effect.Effect<A, E, R>) => Effect.Effect<A, E, R>
/** Everything that can tell who is calling, as ana's request has it. */
const requests: ReadonlyArray<readonly [string, InRequest]> = [
  ['no request', (effect) => effect],
  ['a request with her headers', as('ana')],
  ['a handler that acts for her', (effect) => Effect.provideService(effect, CurrentActor, { id: 'ana' }) as never],
  ['a request with her session', Effect.provideService(Session, 'ana')],
  ['calls that carry her token', RpcClient.withHeaders({ 'x-actor': 'ana' }) as InRequest],
]

const calls = Effect.gen(function* () {
  // First somebody who shows nothing, so that no other call can help.
  expect(yield* tagOf(Note.list())).toBe('AccessDenied')
  expect(yield* tagOf(Note.create({ body: 'x' }))).toBe('AccessDenied')

  const hers = yield* Note.create({ body: 'of ana' }).pipe(as('ana'))
  const his = yield* Note.create({ body: 'of ben' }).pipe(as('ben'))
  const bodies = Effect.map(Note.list(), (notes) => notes.map(({ body }) => body))
  expect(yield* bodies.pipe(as('ben'))).toEqual(['of ben'])
  expect(yield* bodies.pipe(as('ana'))).toEqual(['of ana'])
  expect(yield* tagOf(Note.find(hers.id).pipe(as('ben')))).toBe('NotFound')
  expect(yield* tagOf(Note.delete(hers).pipe(as('ben')))).toBe('NotFound')
  const taken = yield* Stream.runCollect(Note.stream()).pipe(as('ben'))
  expect(taken.map(({ body }) => body)).toEqual(['of ben'])
  const [exposed] = expose(Note, ['count'])
  expect(yield* exposed!.run({}).pipe(as('cat'))).toEqual({ count: 0 })
  // What runs for a call also sees that call, and not the one the app was built in.
  expect((yield* his.sign().pipe(as('ben'))).by).toBe('ben, session of undefined')

  // Many at once, each their own.
  const people = Array.from({ length: 20 }, (_, at) => `p${at}`)
  yield* Effect.forEach(people, (id) => Note.create({ body: id }).pipe(as(id)), { concurrency: 'unbounded' })
  const seen = yield* Effect.forEach(people, (id) => bodies.pipe(as(id)), { concurrency: 'unbounded' })
  expect(seen).toEqual(people.map((id) => [id]))
  expect(yield* tagOf(Note.list())).toBe('AccessDenied')
})

for (const [where, inRequest] of requests) {
  it.live(
    `knows each caller of an app built in ${where}`,
    () =>
      // The calls run outside of what the app was built in.
      Effect.flatMap(inRequest(Layer.build(app)), (built) => Effect.provide(calls, built)).pipe(Effect.scoped),
    60_000,
  )
}

it.live('takes the caller only from the headers of the call, also when it carries others', () =>
  Effect.gen(function* () {
    const carried = RpcClient.withHeaders({ 'x-actor': 'ana' })
    expect(yield* tagOf(carried(Note.list()))).toBe('AccessDenied')
    yield* carried(Note.create({ body: 'of ben' }).pipe(as('ben')))
    expect(yield* Note.count().pipe(as('ben'))).toBe(1)
  }).pipe(Effect.provide(app)),
)

// Five places to build an app that serves requests. In each, ana comes first and ben second.
type Request = <A, E>(call: Effect.Effect<A, E, Operations>) => Effect.Effect<A, E, Database>
const add = Note.create({ body: 'secret of ana' })
const bodies = Effect.map(Note.list(), (notes) => notes.map(({ body }) => body))
const inTurn = (request: Request) =>
  Effect.gen(function* () {
    yield* request(add).pipe(as('ana'))
    expect(yield* request(bodies).pipe(as('ben'))).toEqual([])
    expect(yield* request(bodies).pipe(as('ana'))).toEqual(['secret of ana'])
  })
const inEach: Request = (call) => Effect.provide(call, App)

const places: ReadonlyArray<readonly [string, Effect.Effect<void, any, any>]> = [
  ['before any request', inTurn((call) => call as never).pipe(Effect.provide(App))],
  [
    'by a runtime, on the first request',
    Effect.gen(function* () {
      const runtime = ManagedRuntime.make(Layer.provideMerge(App, Layer.succeedContext(yield* Effect.context<Database>())))
      const running = <A, E>(call: Effect.Effect<A, E, Operations>) => Effect.promise(() => runtime.runPromise(call))
      yield* running(add.pipe(as('ana')))
      expect(yield* running(bodies.pipe(as('ben')))).toEqual([])
      yield* runtime.disposeEffect
    }),
  ],
  [
    'inside the first request, and kept',
    Effect.flatMap(Effect.scope, (scope) => {
      let kept: Context.Context<Operations> | undefined
      return inTurn((call) =>
        Effect.gen(function* () {
          kept ??= yield* Layer.buildWithScope(App, scope)
          return yield* Effect.provide(call, kept)
        }),
      )
    }),
  ],
  ['in each request, one after the other', inTurn(inEach)],
  [
    'in each request, two at once',
    Effect.gen(function* () {
      const isAdded = yield* Deferred.make<void>()
      const isRead = yield* Deferred.make<void>()
      const first = inEach(Effect.andThen(add, Effect.andThen(Deferred.succeed(isAdded, undefined), Deferred.await(isRead))))
      const second = inEach(Effect.ensuring(bodies, Deferred.succeed(isRead, undefined)))
      const [, seen] = yield* Effect.all(
        [first.pipe(as('ana')), Effect.andThen(Deferred.await(isAdded), second.pipe(as('ben')))],
        { concurrency: 2 },
      )
      expect(seen).toEqual([])
    }),
  ],
]
for (const [place, serve] of places) {
  it.live(`gives ben nothing of ana when the app is built ${place}`, () =>
    serve.pipe(Effect.scoped, Effect.provide(migrated)) as Effect.Effect<void, any>, 60_000)
}
