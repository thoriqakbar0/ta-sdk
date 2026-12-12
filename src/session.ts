import * as Domain from '@alchemy.run/domain'
import { Effect, Layer, Schema } from 'effect'
import { RpcMiddleware } from 'effect/rpc'

export class CurrentUser extends Domain.RequestContext<CurrentUser>()('ta-sdk/CurrentUser', Schema.NonEmptyString) {}
export class SignedOut extends Domain.Rejection('SignedOut') {}
export class SessionUnavailable extends Domain.Rejection('SessionUnavailable') {}
export class Session extends RpcMiddleware.Service<Session, { provides: CurrentUser }>()(
  'ta-sdk/Session',
  { error: Schema.Union([SignedOut, SessionUnavailable]) },
) {
  static from(resolve: (headers: Headers) => Promise<{ user: { id: string } } | null>) {
    return Layer.succeed(Session, (operation, { headers }) =>
      Effect.gen(function* () {
        const session = yield* Effect.tryPromise({
          try: () => resolve(new Headers(Object.entries(headers))),
          catch: () => new SessionUnavailable(),
        })
        if (!session?.user.id) return yield* new SignedOut()
        return yield* Effect.provideService(operation, CurrentUser, session.user.id)
      }),
    )
  }
}
