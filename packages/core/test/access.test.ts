import * as Domain from '@alchemy.run/domain'
import { expect, expectTypeOf, it } from '@effect/vitest'
import * as Context from 'effect/Context'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import type * as Rpc from 'effect/rpc/Rpc'
import * as Schema from 'effect/Schema'
import {
  Access,
  AccessEvidence,
  AccessLive,
  CurrentActor,
  FollowsBranches,
  InputGrants,
  SharedGrant,
} from '@ta-sdk/core'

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

/** Three operations that say who runs them. Only the first two can keep to a branch. */
const inBranches = (found: Effect.Success<ReturnType<(typeof AccessEvidence.Service)['resolve']>>) => {
  const input = { also: Schema.optionalKey(Schema.String) }
  const options = { middleware: [Access], input, success: Schema.Unknown } as const
  class ListUnit extends Domain.Query('ListUnit', options) {
    static override readonly rpc = (super.rpc as Rpc.Rpc<string>)
      .annotate(FollowsBranches, true)
      .annotate(InputGrants, ({ also }) => (also === undefined ? [] : [also]))
  }
  class ListProject extends Domain.Query('ListProject', options) {
    static override readonly rpc = (super.rpc as Rpc.Rpc<string>).annotate(FollowsBranches, true)
  }
  class ListProduct extends Domain.Query('ListProduct', options) {}
  const queries = [ListUnit, ListProject, ListProduct] as const
  class Company extends Domain.Model('Company', { aggregates: [], queries }) {}
  class CompanyApi extends Domain.Api('CompanyApi', { model: Company }) {}
  const handlers = queries.map((query) => query.toLayer(Effect.succeed(() => CurrentActor as unknown as Effect.Effect<any>)))
  const [first, ...others] = handlers
  const layer = AccessLive.pipe(
    Layer.provide(Layer.succeed(AccessEvidence, { resolve: () => Effect.succeed(found) })),
    Layer.provideMerge(Company.layer(Layer.mergeAll(first!, ...others))),
    Layer.provide(Domain.InMemory),
  )
  return (operation: 'ListUnit' | 'ListProject' | 'ListProduct', input: { also?: string } = {}) =>
    Effect.gen(function* () {
      const company = yield* CompanyApi.clientInProcess
      return yield* company[operation](input)
    }).pipe(Effect.scoped, Effect.provide(layer)) as Effect.Effect<any, any>
}
const actor = { id: 'greta', scope: 'aster' }
const none = new Set<string>()

it.live('runs an operation in the branches that grant it, and in all of the scope without one', () =>
  Effect.gen(function* () {
    const branches = [
      { within: 'berlin', grants: new Set(['ListUnit', 'ListProject']) },
      { within: 'paris', grants: new Set(['ListUnit']) },
      { within: 'berlin', grants: new Set(['ListUnit']) },
    ]
    const run = inBranches({ actor, grants: none, branches })
    expect(yield* run('ListProject')).toEqual({ ...actor, within: ['berlin'] })
    expect(yield* run('ListUnit')).toEqual({ ...actor, within: ['berlin', 'paris'] })
    // Who holds the grant for everything is not held back by a role in one branch.
    const both = inBranches({ actor, grants: new Set(['ListUnit']), branches })
    expect(yield* both('ListUnit')).toEqual(actor)
    expect(yield* both('ListProject')).toEqual({ ...actor, within: ['berlin'] })
  }),
)

it.live('never adds up what two branches grant', () =>
  Effect.gen(function* () {
    const branches = [
      { within: 'berlin', grants: new Set(['ListUnit']) },
      { within: 'paris', grants: new Set(['ListPerson']) },
    ]
    const needsBoth = { also: 'ListPerson' }
    const refused = yield* Effect.flip(inBranches({ actor, grants: none, branches })('ListUnit', needsBoth))
    expect(refused._tag).toBe('AccessDenied')
    // A grant for everything does count in each branch.
    const run = inBranches({ actor, grants: new Set(['ListPerson']), branches })
    expect(yield* run('ListUnit', needsBoth)).toEqual({ ...actor, within: ['berlin'] })
  }),
)

it.live('refuses a role in one branch where the operation does not say it follows branches', () =>
  Effect.gen(function* () {
    const branches = [{ within: 'berlin', grants: new Set(['ListProduct']) }]
    const refused = yield* Effect.flip(inBranches({ actor, grants: none, branches })('ListProduct'))
    expect(refused).toMatchObject({ _tag: 'AccessDenied', operation: 'ListProduct' })
    for (const branches of [[], undefined]) {
      const found = { actor, grants: none, ...(branches ? { branches } : {}) }
      expect((yield* Effect.flip(inBranches(found)('ListUnit')))._tag).toBe('AccessDenied')
    }
  }),
)

it.live('never narrows an operation whose own grant is for everything, and names what is missing', () =>
  Effect.gen(function* () {
    const inBerlin = (...grants: ReadonlyArray<string>) => [{ within: 'berlin', grants: new Set(grants) }]
    const needsBoth = { also: 'ListPerson' }
    for (const branches of [inBerlin('ListPerson'), inBerlin('ListUnit', 'ListPerson')]) {
      const run = inBranches({ actor, grants: new Set(['ListUnit']), branches })
      expect(yield* run('ListUnit')).toEqual(actor)
      const refused = yield* Effect.flip(run('ListUnit', needsBoth))
      expect(refused).toMatchObject({ _tag: 'AccessDenied', operation: 'ListPerson' })
    }
  }),
)

it.live('stops with the reason when the evidence puts branches on the actor', () =>
  Effect.gen(function* () {
    const claimed = { ...actor, within: ['berlin'] }
    const branches = [{ within: 'berlin', grants: new Set(['ListUnit']) }]
    const handled = Effect.succeed('ran')
    for (const found of [{ actor: claimed, grants: new Set(['ListUnit']) }, { actor: claimed, grants: none, branches }]) {
      const run = inBranches(found)
      expect((yield* Effect.exit(run('ListUnit')))._tag).toBe('Failure')
      const check = yield* Access.pipe(
        Effect.provide(AccessLive.pipe(Layer.provide(Layer.succeed(AccessEvidence, { resolve: () => Effect.succeed(found) })))),
      )
      const call = { headers: {}, payload: {}, rpc: { _tag: 'ListUnit', annotations: Context.empty() } }
      const exit = yield* Effect.exit((check as any)(handled, call))
      expect(String((exit as any).cause)).toContain('Give them in `branches`')
    }
  }).pipe(Effect.scoped) as Effect.Effect<void>,
)

it('does not compile into an app until evidence is supplied', () => {
  expectTypeOf(AccessLive).toEqualTypeOf<Layer.Layer<Access, never, AccessEvidence>>()
})
