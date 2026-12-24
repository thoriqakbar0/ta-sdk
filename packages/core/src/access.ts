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
 * `within` holds the IDs of the branches this one call keeps to: those records and everything
 * below them. Without it the call covers the whole scope, and an empty one covers nothing. Only
 * `Access` sets it.
 *
 * @experimental
 */
export const Actor = Schema.Struct({
  id: Schema.String,
  scope: Schema.optionalKey(Schema.String),
  within: Schema.optionalKey(Schema.Array(Schema.String)),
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

/** What a caller may run, and where. */
interface Evidence {
  readonly actor: Omit<typeof Actor.Type, 'within'>
  /** The operations they may run in the whole scope. */
  readonly grants: ReadonlySet<string>
  /** What they may run beside that, each only at the record `within` names and below it. */
  readonly branches?: ReadonlyArray<{ readonly within: string; readonly grants: ReadonlySet<string> }>
}

/**
 * Supplies the verified actor and the names of the operations it may run in its
 * scope or in some branches of it. Return `undefined` when it proves nobody. It is asked on
 * every call, so do not cache a grant past its revocation.
 *
 * @experimental
 */
export class AccessEvidence extends Context.Service<
  AccessEvidence,
  {
    readonly resolve: (
      headers: Readonly<Record<string, string | undefined>>,
    ) => Effect.Effect<Evidence | undefined>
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
 * Annotates an operation that keeps to `within` of its `CurrentActor`. Without it, only a
 * grant for the whole scope runs the operation, and a role in one branch is refused.
 *
 * @experimental
 */
export const FollowsBranches = Context.Reference<boolean>('@ta-sdk/core/FollowsBranches', {
  defaultValue: () => false,
})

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
      if (!found) return yield* new AccessDenied({ operation: own })
      const { actor, grants, branches = [] } = found
      // Dropping it would give the whole scope to somebody the app meant to keep to a branch.
      if ('within' in actor) {
        const wrong = 'AccessEvidence gave an actor with `within`, which only Access sets.'
        return yield* Effect.die(new TypeError(`${wrong} Give them in \`branches\`, each with its grants.`))
      }
      const missing = needed.find((grant) => !grants.has(grant))
      if (missing === undefined) return yield* Effect.provideService(handler, CurrentActor, actor)

      // Whoever holds its own grant for the whole scope gets all of it or a refusal, never silently less.
      const canNarrow = Context.get(rpc.annotations, FollowsBranches) && !grants.has(own)
      // Each branch must hold all that the whole scope does not, so two of them never add up.
      const granting = branches.filter((branch) =>
        needed.every((grant) => grants.has(grant) || branch.grants.has(grant)),
      )
      if (!canNarrow || granting.length === 0) return yield* new AccessDenied({ operation: missing })
      const within = [...new Set(granting.map((branch) => branch.within))]
      return yield* Effect.provideService(handler, CurrentActor, { ...actor, within })
    })
  }),
)
