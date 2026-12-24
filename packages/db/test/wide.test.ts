import { AccessEvidence } from '@ta-sdk/core'
import { belongsTo, createTables, model, models, Operations, text } from '@ta-sdk/db'
import { describe, expect, it } from '@effect/vitest'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import { as, databases } from './databases.fixture.test.ts'

// D1 allows 100 columns in a table, and as many in a result.
const wide = (fields: number) =>
  model('Wide', Object.fromEntries(Array.from({ length: fields }, (_, at) => [`f${at}`, text.optional().editable()])))
type Wide = ReturnType<typeof wide>
const recoverable = (fields: number) => wide(fields).recoverable() as unknown as Wide
const appOf = (Model: Wide, ...others: ReadonlyArray<Wide>) =>
  models('Crm', [Model, ...others]).pipe(
    Layer.provide(
      Layer.succeed(AccessEvidence, {
        resolve: () => Effect.succeed({ actor: { id: 'ana' }, grants: new Set([Model, ...others].flatMap(({ definition }) => definition.operations)) }),
      }),
    ),
  )

for (const [name, database] of databases) {
  describe(name, () => {
    for (const [kind, isRecoverable, most] of [['model', false, 95], ['recoverable model', true, 94]] as const) {
      it.live(
        `finds in a query, and loads both ways, on a ${kind} with ${most} fields`,
        () => {
          const Unit = model('Unit', { name: text.editable() })
          const texts = Array.from({ length: most - 1 }, (_, at) => `f${at}`)
          const plain = model('Wide', {
            ...Object.fromEntries(texts.map((field) => [field, text.optional().editable()])),
            unit: belongsTo(Unit).editable(),
          })
          const Wide = (isRecoverable ? plain.recoverable() : plain) as any
          const Note = model('Note', { wide: belongsTo(plain).editable() })
          const Notes = isRecoverable ? (model('Note', { wide: belongsTo(Wide).editable() }) as unknown as typeof Note) : Note
          const all = [Unit, Notes] as unknown as ReadonlyArray<Wide>
          return Effect.gen(function* () {
            yield* createTables([Unit, Wide, Notes])
            const unit = yield* Unit.create({ name: 'u' })
            const filled = Object.fromEntries(texts.map((field) => [field, 'a']))
            const wide = yield* Wide.create({ ...filled, unitId: unit.id })
            const note = yield* Notes.create({ wideId: wide.id })
            expect(yield* Wide.where({ f0: 'a' }).find(wide.id)).toEqual(wide)
            expect(yield* Wide.with({ unit: Unit }).find(wide.id)).toEqual({ ...wide, unit })
            expect(yield* Wide.with({ unit: Unit }).list()).toEqual([{ ...wide, unit }])
            expect((yield* (Unit as any).with({ wides: Wide }).find(unit.id)).wides.items).toEqual([wide])
            expect(yield* (Notes as any).with({ wide: Wide }).list()).toEqual([{ ...note, wide }])
            if (!isRecoverable) return
            yield* Wide.delete(wide)
            expect(yield* Wide.deleted.find(wide.id)).toMatchObject({ id: wide.id, ...filled })
          }).pipe(as('ana'), Effect.provide(appOf(Wide, ...all)), Effect.provide(database)) as Effect.Effect<void, any>
        },
        60_000,
      )
    }

    for (const [kind, version, most] of [['model', wide, 95], ['recoverable model', recoverable, 94]] as const) {
      it.live(
        `runs every command on a ${kind} with ${most} fields`,
        () => {
          const Model = version(most)
          const last = `f${most - 1}`
          const call = (operation: string, input: unknown): Effect.Effect<any, any, Operations> =>
            Effect.flatMap(Operations, (operations) => operations.call(operation, input))
          return Effect.gen(function* () {
            yield* createTables([Model])
            const id = 'wide_1'
            yield* call('CreateWide', { id, fields: { f0: 'a', [last]: 'z' } })
            const { reply } = yield* call('UpdateWide', { id, revision: 1, changes: { f0: 'b' } })
            expect(reply).toMatchObject({ id, revision: 2, f0: 'b', [last]: 'z' })
            expect(yield* call('FindWide', { id })).toEqual(reply)
            expect(yield* Model.list()).toEqual([reply])
            yield* call('DeleteWide', { id, revision: 2 })
            if (version === recoverable) {
              expect((yield* call('RestoreWide', { id, revision: 3 })).reply).toMatchObject({ revision: 4, [last]: 'z' })
              yield* call('ForceDeleteWide', { id, revision: 4 })
            }
            expect(yield* Model.list()).toEqual([])
          }).pipe(as('ana'), Effect.provide(appOf(Model)), Effect.provide(database))
        },
        60_000,
      )

      it.live(
        `${name === 'SQLite' ? 'takes' : 'refuses to start with'} a ${kind} with ${most + 1} fields`,
        () => {
          const Model = version(most + 1)
          const starts = Effect.scoped(Layer.build(appOf(Model))).pipe(Effect.asVoid)
          const outcome = (start: Effect.Effect<void, any, any>) =>
            Effect.map(Effect.exit(start), (exit) => (exit._tag === 'Success' ? 'fine' : String(exit.cause)))
          const said = `Wide has ${most + 1} fields, and this database holds at most ${most} in a ${kind}.`
          return Effect.gen(function* () {
            for (const start of [starts, createTables([Model])]) {
              const found = yield* outcome(start)
              if (name === 'SQLite') expect(found).toBe('fine')
              else expect(found).toContain(said)
            }
          }).pipe(Effect.provide(database)) as Effect.Effect<void>
        },
        60_000,
      )
    }
  })
}
