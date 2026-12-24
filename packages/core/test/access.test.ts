import * as Domain from '@alchemy.run/domain'
import { expect, expectTypeOf, it } from '@effect/vitest'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import type * as Rpc from 'effect/rpc/Rpc'
import * as Schema from 'effect/Schema'
import { Access, AccessEvidence, AccessLive, CurrentActor, InputGrants, SharedGrant } from '@ta-sdk/core'

// A server-only app: one action, no auth, tenancy or db package.
class ReportSent extends Domain.Event('ReportSent', {
  by: Schema.String,
  scope: Schema.NullOr(Schema.String),
}) {}

class SendReport extends Domain.Command('SendReport', {
  middleware: [Access],
  input: { reportId: Schema.String },
  events: [ReportSent],
}) {}

const handled: Array<typeof CurrentActor.Service> = []

class Report extends Domain.Aggregate('Report', {
  id: Schema.String,
  state: Schema.Struct({ sent: Schema.Boolean }),
  initial: { sent: false },
  commands: [SendReport],
  keyOf: (command) => command.reportId,
  decide: {
    SendReport: Effect.fn(function* () {
      const actor = yield* CurrentActor
      handled.push(actor)
      return [new ReportSent({ by: actor.id, scope: actor.scope ?? null })]
    }),
  },
  evolve: { ReportSent: () => ({ sent: true }) },
}) {}

class Reports extends Domain.Model('Reports', { aggregates: [Report] }) {}
class ReportsApi extends Domain.Api('ReportsApi', { model: Reports, commands: ['SendReport'] }) {}

const as = (id: string) => ({ headers: { 'x-actor': id } })
const report = { reportId: 'r1' }

const app = (resolve: (typeof AccessEvidence.Service)['resolve']) => {
  handled.length = 0
  return AccessLive.pipe(
    Layer.provide(Layer.succeed(AccessEvidence, { resolve })),
    Layer.provideMerge(Reports.layer(Layer.empty)),
    Layer.provide(Domain.InMemory),
  )
}

it.live('runs a granted action once, as the verified actor', () =>
  Effect.gen(function* () {
    const reports = yield* ReportsApi.clientInProcess
    yield* reports.SendReport(report, as('ana'))
    expect(handled).toEqual([{ id: 'ana', scope: 'w1' }])
  }).pipe(
    Effect.scoped,
    Effect.provide(
      app((headers) =>
        Effect.succeed({
          actor: { id: headers['x-actor'] ?? '', scope: 'w1' },
          grants: new Set(['SendReport']),
        }),
      ),
    ),
  ),
)

it.live('needs no scope in an app without tenancy', () =>
  Effect.gen(function* () {
    const reports = yield* ReportsApi.clientInProcess
    yield* reports.SendReport(report)
    expect(handled).toEqual([{ id: 'job' }])
  }).pipe(
    Effect.scoped,
    Effect.provide(
      app(() => Effect.succeed({ actor: { id: 'job' }, grants: new Set(['SendReport']) })),
    ),
  ),
)

it.live('never runs the handler without evidence, without the grant or after revocation', () => {
  const grants: Record<string, Set<string>> = {
    ana: new Set(['SendReport']),
    eve: new Set(['OtherAction']),
  }
  return Effect.gen(function* () {
    const reports = yield* ReportsApi.clientInProcess
    for (const caller of [{}, as('nobody'), as('eve')]) {
      const refused = yield* reports.SendReport(report, caller).pipe(Effect.flip)
      expect(refused).toMatchObject({ _tag: 'AccessDenied', operation: 'SendReport' })
    }
    // The call is built while the grant holds and runs after it is gone.
    const pending = reports.SendReport(report, as('ana'))
    grants['ana']?.clear()
    expect((yield* pending.pipe(Effect.flip))._tag).toBe('AccessDenied')
    expect(handled).toEqual([])
  }).pipe(
    Effect.scoped,
    Effect.provide(
      app((headers) =>
        Effect.sync(() => {
          const id = headers['x-actor']
          const held = id === undefined ? undefined : grants[id]
          return id && held ? { actor: { id }, grants: held } : undefined
        }),
      ),
    ),
  )
})

it.live('never runs the handler when the evidence lookup breaks', () =>
  Effect.gen(function* () {
    const reports = yield* ReportsApi.clientInProcess
    const exit = yield* reports.SendReport(report, as('ana')).pipe(Effect.exit)
    expect(exit._tag).toBe('Failure')
    expect(handled).toEqual([])
  }).pipe(Effect.scoped, Effect.provide(app(() => Effect.die('directory offline')))),
)

it.live('checks the grant an operation shares, and not the one it is named after', () => {
  class CountReports extends Domain.Query('CountReports', { middleware: [Access], success: Schema.Int }) {
    static override readonly rpc = (super.rpc as Rpc.Rpc<string>).annotate(SharedGrant, 'SendReport')
  }
  class Counted extends Domain.Model('Counted', { aggregates: [], queries: [CountReports] }) {}
  class CountedApi extends Domain.Api('CountedApi', { model: Counted }) {}
  const evidence = Layer.succeed(AccessEvidence, {
    resolve: (headers) =>
      Effect.succeed({ actor: { id: 'ana' }, grants: new Set([headers['x-actor'] ?? '']) }),
  })
  return Effect.gen(function* () {
    const counted = yield* CountedApi.clientInProcess
    expect(yield* counted.CountReports({}, as('SendReport'))).toBe(3)
    const refused = yield* Effect.flip(counted.CountReports({}, as('CountReports')))
    expect(refused).toMatchObject({ _tag: 'AccessDenied', operation: 'SendReport' })
  }).pipe(
    Effect.scoped,
    Effect.provide(
      AccessLive.pipe(
        Layer.provide(evidence),
        Layer.provideMerge(Counted.layer(CountReports.toLayer(Effect.succeed(() => Effect.succeed(3))))),
        Layer.provide(Domain.InMemory),
      ),
    ),
  )
})

it.live('also checks the grants that the input asks for, before the handler runs', () => {
  let ran = 0
  class ReadReports extends Domain.Query('ReadReports', {
    middleware: [Access],
    input: { by: Schema.optionalKey(Schema.String) },
    success: Schema.Int,
  }) {
    static override readonly rpc = (super.rpc as Rpc.Rpc<string>).annotate(InputGrants, ({ by }) =>
      by === undefined ? [] : [`Read${by}`],
    )
  }
  class Read extends Domain.Model('Read', { aggregates: [], queries: [ReadReports] }) {}
  class ReadApi extends Domain.Api('ReadApi', { model: Read }) {}
  const evidence = Layer.succeed(AccessEvidence, {
    resolve: (headers) =>
      Effect.succeed({ actor: { id: 'ana' }, grants: new Set((headers['x-actor'] ?? '').split(' ')) }),
  })
  const handler = ReadReports.toLayer(Effect.succeed(() => Effect.sync(() => (ran += 1))))
  return Effect.gen(function* () {
    const read = yield* ReadApi.clientInProcess
    expect(yield* read.ReadReports({}, as('ReadReports'))).toBe(1)
    expect(yield* read.ReadReports({ by: 'People' }, as('ReadReports ReadPeople'))).toBe(2)
    const refused = yield* Effect.flip(read.ReadReports({ by: 'People' }, as('ReadReports')))
    expect(refused).toMatchObject({ _tag: 'AccessDenied', operation: 'ReadPeople' })
    const neither = yield* Effect.flip(read.ReadReports({ by: 'People' }, as('ReadPeople')))
    expect(neither).toMatchObject({ _tag: 'AccessDenied', operation: 'ReadReports' })
    expect(ran).toBe(2)
  }).pipe(
    Effect.scoped,
    Effect.provide(
      AccessLive.pipe(
        Layer.provide(evidence),
        Layer.provideMerge(Read.layer(handler)),
        Layer.provide(Domain.InMemory),
      ),
    ),
  )
})

it('does not compile into an app until evidence is supplied', () => {
  expectTypeOf(AccessLive).toEqualTypeOf<Layer.Layer<Access, never, AccessEvidence>>()
})
