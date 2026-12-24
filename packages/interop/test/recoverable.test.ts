import { AccessEvidence } from '@ta-sdk/core'
import { createTables, expose, integer, model, models, text } from '@ta-sdk/db'
import { client } from '@ta-sdk/interop/client'
import { api } from '@ta-sdk/interop/http'
import { mcp } from '@ta-sdk/interop/mcp'
import { describe, expect, expectTypeOf, it } from '@effect/vitest'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import * as McpProtocol from 'effect/ai/McpProtocol'
import * as McpTest from 'effect/ai/McpTest'
import { databases } from '../../db/test/databases.fixture.test.ts'

const Deal = model('Deal', {
  title: text.unique().editable(),
  amount: integer.default(0).editable(),
}).recoverable()
const offered = expose(Deal, ['create', 'find', 'list', 'delete', 'restore', 'forceDelete', 'listDeleted'])
const Api = api('Crm', [offered])
const Tools = mcp('Crm', [offered])

/** Ana may do everything. Anyone else holds only the grants in their name, as in `ListDeal,DeleteDeal`. */
const evidence = Layer.succeed(AccessEvidence, {
  resolve: ({ person = '' }) =>
    Effect.succeed({
      actor: { id: person, scope: 'team' },
      grants: new Set(person === 'ana' ? Deal.definition.operations : person.split(',')),
    }),
})

const refusalOf = (call: Promise<unknown>) =>
  Effect.promise(() =>
    call.then(
      () => 'done',
      (error: { readonly code?: string }) => error.code,
    ),
  )

for (const [name, database] of databases) {
  const app = models('Crm', [Deal]).pipe(
    Layer.provide(evidence),
    Layer.provideMerge(Layer.effectDiscard(createTables([Deal]))),
    Layer.provide(database),
    Layer.orDie,
  )
  const slow = 30_000

  describe(name, () => {
    it.live('deletes, lists and restores through the typed client, over HTTP', () =>
      Effect.gen(function* () {
        const { fetch } = yield* Effect.acquireRelease(
          Effect.sync(() => Api.serve(app)),
          ({ dispose }) => Effect.promise(dispose),
        )
        const as = (person: string) =>
          client<typeof Api>('https://crm.example', { fetch, headers: { person } })
        const crm = as('ana')
        const { id } = yield* Effect.promise(() => crm.CreateDeal({ title: 'Site' }))
        expect(yield* Effect.promise(() => crm.DeleteDeal({ id, revision: 1 }))).toEqual({ deleted: id })
        expect(yield* refusalOf(crm.FindDeal({ id }))).toBe('NotFound')
        expect((yield* Effect.promise(() => crm.ListDeal())).items).toEqual([])

        const { items } = yield* Effect.promise(() =>
          crm.ListDeletedDeal({
            where: { deletedAt: { min: new Date('2026-01-01') } },
            orderBy: { deletedAt: 'desc' },
            limit: 5,
          }),
        )
        const [gone] = items
        expect(items).toEqual([expect.objectContaining({ id, title: 'Site', revision: 2 })])
        expectTypeOf(gone!.deletedAt).toEqualTypeOf<string>()
        expect(yield* refusalOf(as('ListDeal,ListDeletedDeal').ListDeletedDeal())).toBe('AccessDenied')
        expect(yield* refusalOf(as('RestoreDeal').ListDeletedDeal())).toBe('done')

        const other = yield* Effect.promise(() => crm.CreateDeal({ title: 'Site' }))
        const taken = yield* Effect.promise(() => crm.RestoreDeal({ id, revision: 2 }).catch((error) => error))
        expect(crm.RestoreDeal.refused(taken) && taken.code === 'NotUnique' && taken.detail).toBe('title')
        const removed = yield* Effect.promise(() => crm.ForceDeleteDeal({ id: other.id, revision: 1 }))
        expect(removed).toEqual({ deleted: other.id })
        const back = yield* Effect.promise(() => crm.RestoreDeal({ id, revision: 2 }))
        expect(back).toMatchObject({ id, title: 'Site', revision: 3, deletedAt: null })
        expectTypeOf(back.deletedAt).toEqualTypeOf<null>()
      }).pipe(Effect.scoped),
      slow,
    )

    it.live('tells an agent what comes back and what does not', () =>
      Effect.gen(function* () {
        const agent = yield* McpTest.makeClient(Tools.layer({ headers: { person: 'ana' } }), {
          protocols: [McpProtocol.v2025_11_25],
        })
        const { tools } = yield* agent.listTools()
        const destructive = tools.map(({ name, annotations }) => [name, annotations?.destructiveHint])
        expect(Object.fromEntries(destructive)).toEqual({
          CreateDeal: false,
          FindDeal: false,
          ListDeal: false,
          DeleteDeal: false,
          RestoreDeal: false,
          ForceDeleteDeal: true,
          ListDeletedDeal: false,
        })
        expect(tools.find(({ name }) => name === 'DeleteDeal')?.description).toContain('can be restored later')

        const call = (name: string, input: Record<string, unknown>) =>
          Effect.map(
            agent.callTool({ name, arguments: input }),
            ({ structuredContent }) => structuredContent as any,
          )
        const { id } = yield* call('CreateDeal', { title: 'Site' })
        yield* call('DeleteDeal', { id, revision: 1 })
        const { items } = yield* call('ListDeletedDeal', { where: { id } })
        expect(items).toMatchObject([{ id, revision: 2, deletedAt: expect.any(String) }])
        expect(yield* call('ListDeal', { where: { deletedAt: null } })).toMatchObject({ code: 'InvalidInput' })
        expect(yield* call('RestoreDeal', { id, revision: 1 })).toMatchObject({ code: 'Conflict' })
        expect(yield* call('RestoreDeal', { id, revision: 2 })).toMatchObject({ id, deletedAt: null })
        expect(yield* call('ForceDeleteDeal', { id, revision: 3 })).toEqual({ deleted: id })
        expect(yield* call('RestoreDeal', { id, revision: 3 })).toMatchObject({ code: 'NotFound' })
      }).pipe(Effect.scoped, Effect.provide(app)),
      slow,
    )
  })
}

it('offers recovery only for a model that has it', () => {
  const Note = model('Note', { body: text.editable() }).actions({ restore: { set: { body: '' } } })
  // @ts-expect-error a deleted note is gone for good
  expect(() => expose(Note, ['forceDelete'])).toThrow('Note.forceDelete cannot be exposed')
  // @ts-expect-error so there are none to list
  expect(() => expose(Note, ['listDeleted'])).toThrow('Note.listDeleted cannot be exposed')
  // Its own action keeps the name, and what it takes and gives.
  const [restore] = expose(Note, ['restore'])
  expect(restore).toMatchObject({ name: 'RestoreNote', kind: 'change' })
  expect(expose(Note, ['delete'])[0]?.kind).toBe('delete')
})
