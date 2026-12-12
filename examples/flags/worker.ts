import { Effect, Layer, Schema } from 'effect'
import { HttpApi, HttpApiBuilder, HttpApiEndpoint, HttpApiGroup } from 'effect/http-api'
import { Actor, createApp } from 'ta-sdk/effect'
import { defineFlags } from 'ta-sdk/flags'
import config from './flags.json' with { type: 'json' }

const flags = defineFlags(config)
const api = HttpApi.make('features').add(
  HttpApiGroup.make('features').add(
    HttpApiEndpoint.get('current', '/api/features', {
      success: Schema.Struct({ newInbox: Schema.Boolean, quickSearch: Schema.Boolean }),
    }),
  ),
)

const handlers = HttpApiBuilder.group(api, 'features', (group) =>
  group.handle('current', () => Actor.pipe(Effect.map(({ id }) => ({
    // This example only has personal workspaces, keyed by the signed-in user's ID.
    newInbox: flags.enabled('new-inbox', { workspaceId: id }),
    quickSearch: flags.enabled('quick-search', { userId: id }),
  })))),
)

export default createApp({
  page: () => '<p>Sign in and request /api/features</p>',
  routes: HttpApiBuilder.layer(api).pipe(Layer.provide(handlers)),
})
