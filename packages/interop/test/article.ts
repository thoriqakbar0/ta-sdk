import { AccessEvidence } from '@ta-sdk/core'
import { boolean, createTables, expose, model, models, text } from '@ta-sdk/db'
import { api } from '@ta-sdk/rpc/http'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'

export const Article = model('Article', {
  headline: text.min(1).editable(),
  published: boolean.default(false).readonly(),
}).actions({
  publish: { set: { published: true } },
})

export const Api = api('News', [expose(Article, ['create', 'publish'])], { path: '/api' })

const editor = Layer.succeed(AccessEvidence, {
  resolve: () => Effect.succeed({
    actor: { id: 'local-editor' },
    grants: new Set(['CreateArticle', 'PublishArticle']),
  }),
})

export const App = models('News', [Article]).pipe(
  Layer.provide(editor),
  Layer.provideMerge(Layer.effectDiscard(createTables([Article]))),
)
