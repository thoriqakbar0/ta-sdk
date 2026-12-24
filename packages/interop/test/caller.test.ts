import { AccessEvidence, RequestHeaders } from '@ta-sdk/core'
import { createTables, expose, model, models, type Operations, text } from '@ta-sdk/db'
import { SQLite } from '@ta-sdk/db/sqlite'
import { expect, it } from '@effect/vitest'
import { api } from '@ta-sdk/interop/http'
import { mcp } from '@ta-sdk/interop/mcp'
import type * as Context from 'effect/Context'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import * as McpProtocol from 'effect/ai/McpProtocol'
import * as McpTest from 'effect/ai/McpTest'

const Note = model('Note', { body: text.editable() })
const offered = [expose(Note, ['create', 'list'])]
const app = models('Notes', [Note]).pipe(
  Layer.provide(
    Layer.succeed(AccessEvidence, {
      resolve: ({ token }) =>
        Effect.succeed(token === undefined ? undefined : { actor: { id: token }, grants: new Set(['CreateNote', 'ListNote']) }),
    }),
  ),
  Layer.provideMerge(Layer.effectDiscard(Effect.orDie(createTables([Note])))),
  Layer.provide(Layer.orDie(SQLite.layer({ filename: ':memory:' }))),
)
const inRequestOfAna = Effect.provideService(RequestHeaders, { token: 'ana' })
/** An app built while ana's request runs, and then kept for everybody. */
const kept = <A, E>(test: (built: Context.Context<Operations>) => Effect.Effect<A, E, any>) =>
  Effect.flatMap(inRequestOfAna(Layer.build(app)), test).pipe(Effect.scoped) as Effect.Effect<A, E>

it.live('answers each HTTP request as its own caller, also when the app was built in one of ana', () =>
  kept((built) =>
    Effect.gen(function* () {
      const { handle } = api('Notes', offered)
      const post = (route: string, token: string | undefined, input: object = {}) => {
        const headers = { 'content-type': 'application/json', ...(token === undefined ? {} : { token }) }
        const request = new Request(`https://notes.example/${route}`, { method: 'POST', headers, body: JSON.stringify(input) })
        // Also when another request is around this one.
        const answered = handle(request).pipe(Effect.provide(built), inRequestOfAna)
        return Effect.flatMap(answered, (response) =>
          Effect.map(Effect.promise(() => response.json()), (body: any) => ({ status: response.status, body })),
        )
      }
      expect((yield* post('CreateNote', 'ana', { body: 'secret of ana' })).status).toBe(200)
      expect(yield* post('ListNote', 'ben')).toMatchObject({ status: 200, body: { items: [] } })
      expect(yield* post('ListNote', undefined)).toMatchObject({ status: 403, body: { code: 'AccessDenied' } })
      expect((yield* post('ListNote', 'ana')).body.items).toHaveLength(1)
    }),
  ),
)

it.live('runs MCP tools as the caller of their server, also when it starts in a request of ana', () =>
  kept((built) =>
    Effect.gen(function* () {
      const list = Effect.fn(function* (headers: Record<string, string>) {
        const client = yield* McpTest.makeClient(mcp('Notes', offered).layer({ headers }), {
          protocols: [McpProtocol.v2025_11_25],
        })
        yield* client.callTool({ name: 'CreateNote', arguments: { body: 'mine' } })
        return (yield* client.callTool({ name: 'ListNote', arguments: {} })).structuredContent as any
      })
      const inRequest = (headers: Record<string, string>) => list(headers).pipe(Effect.provide(built), inRequestOfAna)
      expect((yield* inRequest({ token: 'ana' })).items).toHaveLength(1)
      expect((yield* inRequest({ token: 'ben' })).items).toHaveLength(1)
      expect(yield* inRequest({})).toMatchObject({ code: 'AccessDenied' })
    }),
  ),
)
