import * as Domain from '@alchemy.run/domain'
import * as Context from 'effect/Context'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import * as RpcMiddleware from 'effect/rpc/RpcMiddleware'
import * as Schema from 'effect/Schema'
import { disclose } from './error.ts'

/**
 * Who is calling, as verified on the server. `scope` is the tenant the call
 * acts in. Leave it out in an app without tenancy.
 *
 * @experimental
 */
export const Actor = Schema.Struct({
  id: Schema.String,
  scope: Schema.optionalKey(Schema.String),
})

/**
 * The verified actor of the current request. Handlers read it here, never from input.
 *
 * @experimental
 */
export class CurrentActor extends Domain.RequestContext<CurrentActor>()(
  '@ta-sdk/core/CurrentActor',
  Actor,
) {}

/** The caller may not run this operation. It does not say why. */
export class AccessDenied extends Schema.TaggedError<AccessDenied>()('AccessDenied', {
  operation: Schema.String,
}) {}
disclose(AccessDenied, {
  message: 'You may not run this operation.',
  next: 'Do not retry. Ask whoever runs this app to allow it.',
})

/** The headers `AccessEvidence` checks for the current request. Empty means no caller. */
export const RequestHeaders = Context.Reference<Readonly<Record<string, string>>>(
  '@ta-sdk/core/RequestHeaders',
  { defaultValue: () => ({}) },
)

/**
 * Supplies the verified actor and the names of the operations it may run in its
 * scope. Return `undefined` when either is missing. It is asked on every call,
 * so do not cache a grant past its revocation.
 *
 * @experimental
 */
export class AccessEvidence extends Context.Service<
  AccessEvidence,
  {
    readonly resolve: (headers: Readonly<Record<string, string | undefined>>) => Effect.Effect<
      { readonly actor: typeof Actor.Type; readonly grants: ReadonlySet<string> } | undefined
    >
  }
>()('@ta-sdk/core/AccessEvidence') {}

/**
 * Annotates an operation that needs the grant of another one. Without it, an operation
 * needs the grant it is named after.
 *
 * @experimental
 */
export const SharedGrant = Context.Reference<string | undefined>('@ta-sdk/core/SharedGrant', {
  defaultValue: () => undefined,
})

/**
 * Annotates an operation whose input can ask for more than its own grant covers. Gives the
 * grants this input needs as well.
 *
 * @experimental
 */
export const InputGrants = Context.Reference<(input: any) => ReadonlyArray<string>>(
  '@ta-sdk/core/InputGrants',
  { defaultValue: () => () => [] },
)

/**
 * Domain middleware that refuses a call before its handler runs. It protects
 * only operations that list it, and only calls made through a Domain Api. A
 * command sent straight to an aggregate skips it.
 *
 * @experimental
 */
export class Access extends RpcMiddleware.Service<Access, { provides: CurrentActor }>()(
  '@ta-sdk/core/Access',
  { error: AccessDenied },
) {}

/** @experimental */
export const AccessLive = Layer.effect(
  Access,
  Effect.gen(function* () {
    const evidence = yield* AccessEvidence
    return Effect.fn(function* (handler, { headers, payload, rpc }) {
      const found = yield* evidence.resolve(headers)
      const own = Context.get(rpc.annotations, SharedGrant) ?? rpc._tag
      const { input } = payload as { readonly input?: unknown }
      const needed = [own, ...Context.get(rpc.annotations, InputGrants)(input)]
      const missing = needed.find((grant) => !found?.grants.has(grant))
      if (!found || missing !== undefined) return yield* new AccessDenied({ operation: missing ?? own })
      return yield* Effect.provideService(handler, CurrentActor, found.actor)
    })
  }),
)
