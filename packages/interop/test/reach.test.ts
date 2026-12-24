import { expose } from '@ta-sdk/db'
import { describe, expect, it } from '@effect/vitest'
import { api } from '@ta-sdk/interop/http'
import { mcp } from '@ta-sdk/interop/mcp'
import * as Effect from 'effect/Effect'
import * as McpProtocol from 'effect/ai/McpProtocol'
import * as McpTest from 'effect/ai/McpTest'
import { appOn, manages, organisation, Paper, Project, Unit } from '../../db/test/branches.fixture.test.ts'
import { databases } from '../../db/test/databases.fixture.test.ts'

const usual = ['create', 'update', 'delete', 'find', 'list', 'first', 'count', 'exists', 'aggregate'] as const
const offered = [
  expose(Unit, [...usual, 'rename']),
  expose(Project, [...usual, 'restore', 'forceDelete', 'listDeleted', 'finish']),
  expose(Paper, usual),
]
const operations = offered.flat()

type Call = (operation: string, input: object) => Effect.Effect<unknown, any, any>

/** Each way in, as greta. Both give what the caller gets, a refusal too. */
const waysIn: ReadonlyArray<readonly [string, Effect.Effect<Call, any, any>]> = [
  [
    'HTTP',
    Effect.sync(() => {
      const { handle } = api('Org', offered)
      return (operation, input) => {
        const headers = { 'content-type': 'application/json', 'x-actor': 'greta' }
        const request = new Request(`https://org.example/${operation}`, { method: 'POST', headers, body: JSON.stringify(input) })
        return Effect.flatMap(handle(request), (response) =>
          Effect.map(Effect.promise(() => response.text()), (text) => ({ status: response.status, text })),
        )
      }
    }),
  ],
  [
    'MCP',
    Effect.gen(function* () {
      const server = mcp('Org', offered).layer({ headers: { 'x-actor': 'greta' } })
      const client = yield* McpTest.makeClient(server, { protocols: [McpProtocol.v2025_11_25] })
      return (operation, input) => client.callTool({ name: operation, arguments: input as never })
    }),
  ],
]

interface Record {
  readonly id: string
  readonly revision: number
}
/** What a caller sends to run an operation on one record. */
const inputs = (key: string, { id, revision }: Record): object => {
  if (key === 'find') return { id }
  if (key === 'aggregate') return { where: { id }, aggregates: { all: { kind: 'count' } } }
  if (['list', 'first', 'count', 'exists', 'listDeleted'].includes(key)) return { where: { id } }
  if (key === 'update') return { id, revision, changes: {} }
  if (key === 'rename') return { id, revision, input: { name: 'x' } }
  return { id, revision }
}
const created: { readonly [model: string]: (id: string) => object } = {
  Unit: (parentId) => ({ name: 'x', parentId }),
  Project: (unitId) => ({ title: 'x', unitId }),
  Paper: (unitId) => ({ title: 'x', unitId, payerId: unitId }),
}

for (const [database, layer] of databases) {
  describe(database, () => {
    for (const [way, open] of waysIn) {
      it.live(
        `gives a role in one branch the same answer over ${way} for a hidden record as for none`,
        () =>
          Effect.gen(function* () {
            const { berlin, europe, inBerlin, inLondon } = yield* organisation
            manages(berlin.id)
            const call = yield* open
            for (const { name, kind, outline } of operations) {
              const { model, key } = outline!
              const isDeleted = ['restore', 'listDeleted'].includes(key)
              const answer = (from: typeof inLondon | undefined) => {
                const none = { id: `${model.toLowerCase()}_none`, revision: 1 }
                const found = from && (isDeleted ? from.gone : from[model.toLowerCase() as 'unit' | 'project' | 'paper'])
                const input = key === 'create' ? created[model]!(from?.unit.id ?? 'unit_none') : inputs(key, found ?? none)
                return Effect.map(call(name, input), (given) => JSON.stringify(given))
              }
              const [inside, outside, unknown] = [yield* answer(inBerlin), yield* answer(inLondon), yield* answer(undefined)]
              expect([name, outside]).toEqual([name, unknown])
              if (kind === 'read') {
                expect([name, inside === outside]).toEqual([name, false])
                expect([name, inside]).toEqual([name, expect.not.stringContaining('"code"')])
              } else {
                for (const refused of [inside, outside]) expect([name, refused]).toEqual([name, expect.stringContaining('AccessDenied')])
              }
            }
            const within = (id: string) =>
              Effect.map(call('CountProject', { where: { unitId: { within: id } } }), (given) => JSON.stringify(given))
            const none = yield* within('unit_none')
            for (const id of [europe.id, inLondon.unit.id]) expect(yield* within(id)).toBe(none)
            expect(yield* within(berlin.id)).not.toBe(none)
          }).pipe(Effect.scoped, Effect.provide(appOn(layer))) as Effect.Effect<void>,
        60_000,
      )
    }
  })
}
