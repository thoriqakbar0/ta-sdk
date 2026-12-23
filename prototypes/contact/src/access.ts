import * as Domain from '@alchemy.run/domain'
import * as Context from 'effect/Context'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import * as RpcMiddleware from 'effect/rpc/RpcMiddleware'
import * as Schema from 'effect/Schema'

export const Actor = Schema.Struct({ id: Schema.String, workspaceId: Schema.String })

export class CurrentActor extends Domain.RequestContext<CurrentActor>()(
  'prototype/CurrentActor',
  Actor,
) {}

export class AccessDenied extends Schema.TaggedError<AccessDenied>()('AccessDenied', {
  operation: Schema.String,
}) {}

/** Supplies the verified actor and the operations it may run, looked up per call. */
export class Evidence extends Context.Service<
  Evidence,
  {
    readonly resolve: (headers: Readonly<Record<string, string | undefined>>) => Effect.Effect<
      { readonly actor: typeof Actor.Type; readonly grants: ReadonlySet<string> } | undefined
    >
  }
>()('prototype/Evidence') {}

export class Access extends RpcMiddleware.Service<Access, { provides: CurrentActor }>()(
  'prototype/Access',
  { error: AccessDenied },
) {}

export const AccessLive = Layer.effect(
  Access,
  Effect.gen(function* () {
    const evidence = yield* Evidence
    return Effect.fn(function* (handler, { headers, rpc }) {
      const found = yield* evidence.resolve(headers)
      if (!found?.grants.has(rpc._tag)) return yield* new AccessDenied({ operation: rpc._tag })
      return yield* Effect.provideService(handler, CurrentActor, found.actor)
    })
  }),
)
