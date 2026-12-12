// Compile-time checks only. Each @ts-expect-error should fail if a service boundary disappears.
import { Effect, Layer } from 'effect'
import { HttpApi, HttpApiBuilder, HttpApiEndpoint, HttpApiGroup } from 'effect/http-api'
import { Actor, authorize, createApp, Forbidden, tenantScope } from 'ta-sdk/effect'

const api = HttpApi.make('test').add(
  HttpApiGroup.make('workspace').add(HttpApiEndpoint.get('visit', '/visit', { error: Forbidden })),
)
const restricted = authorize('workspace:visit').pipe(Effect.asVoid)
const handlers = HttpApiBuilder.group(api, 'workspace', (h) => h.handle('visit', () => restricted))
const page = () => ''
createApp({
  page,
  // @ts-expect-error The generic Worker has no Tenant until membership has been resolved.
  routes: HttpApiBuilder.layer(api).pipe(Layer.provide(handlers)),
})
const scope = tenantScope(() => Effect.succeed({ role: 'visitor', permissions: ['workspace:visit'] }))
const scoped: Effect.Effect<void, Forbidden, Actor> = scope('example', restricted)
// @ts-expect-error Scoping a request cannot supply the authenticated actor itself.
const anonymous: Effect.Effect<void, Forbidden> = scoped
// @ts-expect-error A role without explicit permissions is not a membership.
tenantScope(() => Effect.succeed({ role: 'visitor' }))
