import { AccessEvidence, publicError } from '@ta-sdk/core'
import { createTables, Database, integer, model, models, oneOf, Operations, text } from '@ta-sdk/db'
import { describe, expect, it } from '@effect/vitest'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import type { Fields } from '../src/fields.ts'
import { as, databases, tagOf } from './databases.fixture.test.ts'

// Records made by one version of an app, used by the next one after its table was changed by hand.
const slow = 60_000
const add = (column: string) => `ALTER TABLE person ADD ${column}`
const rename = 'ALTER TABLE person RENAME phone TO mobile'

const person = (fields: Fields) =>
  model('Person', { name: text.editable(), ...fields }).actions({ rename: { set: ['name'] } })
type Person = ReturnType<typeof person>
const recoverable = (fields: Fields) => person(fields).recoverable() as unknown as Person

const appOf = (Model: { readonly definition: Person['definition'] }) =>
  models('Crm', [Model as Person]).pipe(
    Layer.provide(
      Layer.succeed(AccessEvidence, {
        resolve: (headers) => {
          const id = headers['x-actor'] ?? ''
          const grants = new Set(Model.definition.operations)
          return Effect.succeed({ actor: { id, scope: id === 'ben' ? 'other' : 'team' }, grants })
        },
      }),
    ),
  )
const call = (operation: string, input: unknown): Effect.Effect<any, any, Operations> =>
  Effect.map(
    Effect.flatMap(Operations, (operations) => operations.call(operation, input)),
    // A command answers with more than its reply.
    (answer: any) => (operation === 'FindPerson' ? answer : answer.reply),
  )
const execute = (statement: string) => Effect.flatMap(Database, (database) => database.execute(statement))
/** Runs calls of ana on this version of the app, which is there before anybody calls. */
const using = (Model: Person) => <A, E, R>(calls: Effect.Effect<A, E, R>) =>
  calls.pipe(as('ana'), Effect.provide(appOf(Model)))
const run = <A, E>(test: Effect.Effect<A, E, any>, database: Layer.Layer<Database>) =>
  test.pipe(Effect.provide(database)) as Effect.Effect<A, E>

const phone = { name: 'Sam', phone: '123' }
const sam = { name: 'Sam' }

/** Before, after, the SQL between them, what was created, and what an old record then holds as well. */
const cases: ReadonlyArray<
  readonly [string, Fields, Fields, ReadonlyArray<string>, Record<string, unknown>, Record<string, unknown>]
> = [
  ['gained an optional field', {}, { phone: text.optional().editable() }, [add('phone text')], sam, {}],
  [
    'gained a nullable field',
    {},
    { phone: text.nullable().optional().editable() },
    [add('phone text')],
    sam,
    { phone: null },
  ],
  [
    'gained a required field that was filled in',
    {},
    { age: integer.default(3).editable() },
    [add('age integer NOT NULL DEFAULT 3')],
    sam,
    { age: 3 },
  ],
  [
    'had a required field renamed',
    { phone: text.editable() },
    { mobile: text.editable() },
    [rename],
    phone,
    { mobile: '123' },
  ],
  [
    'had an optional field renamed',
    { phone: text.optional().editable() },
    { mobile: text.optional().editable() },
    [rename],
    phone,
    { mobile: '123' },
  ],
  [
    'lost a field',
    { phone: text.editable() },
    {},
    ['ALTER TABLE person DROP phone'],
    phone,
    {},
  ],
  [
    'had a private field made readable',
    { phone: text.default('9') },
    { phone: text.default('9').readonly() },
    [],
    sam,
    { phone: '9' },
  ],
]

for (const [name, database] of databases) {
  describe(name, () => {
    for (const [what, before, after, statements, input, holds] of cases) {
      for (const [kind, version] of [['record', person], ['recoverable record', recoverable]] as const) {
        it.live(
          `updates, acts on and deletes a ${kind} whose model ${what}`,
          () =>
            run(
              Effect.gen(function* () {
                const Old = version(before)
                yield* createTables([Old])
                const id = 'person_1'
                yield* call('CreatePerson', { id, fields: input }).pipe(using(Old))
                yield* Effect.forEach(statements, execute)
                yield* Effect.gen(function* () {
                  const old = { id, revision: 1 }
                  const updated = yield* call('UpdatePerson', { ...old, changes: { name: 'Ann' } })
                  const { createdAt, updatedAt, ...rest } = updated
                  const deletedAt = version === recoverable ? { deletedAt: null } : {}
                  expect(rest).toEqual({ id, revision: 2, name: 'Ann', ...holds, ...deletedAt })
                  expect(yield* call('FindPerson', { id })).toEqual(updated)
                  const kim = { id, revision: 2, input: { name: 'Kim' } }
                  expect(yield* call('RenamePerson', kim)).toMatchObject({ revision: 3, name: 'Kim', ...holds })
                  expect(yield* tagOf(call('DeletePerson', old))).toBe('Conflict')
                  yield* call('DeletePerson', { id, revision: 3 })
                  expect(yield* tagOf(call('DeletePerson', { id, revision: 3 }))).toBe('NotFound')
                  if (version === person) return
                  const back = yield* call('RestorePerson', { id, revision: 4 })
                  expect(back).toMatchObject({ revision: 5, name: 'Kim', deletedAt: null, ...holds })
                  yield* call('ForceDeletePerson', { id, revision: 5 })
                }).pipe(using(version(after)))
              }),
              database,
            ),
          slow,
        )
      }
    }

    it.live(
      'restores and acts on a record whose model became recoverable',
      () =>
        run(
          Effect.gen(function* () {
            const Old = person({})
            yield* createTables([Old])
            const id = 'person_1'
            yield* call('CreatePerson', { id, fields: sam }).pipe(using(Old))
            yield* execute(add('deletedAt integer'))
            yield* Effect.gen(function* () {
              expect(yield* call('RenamePerson', { id, revision: 1, input: { name: 'Ann' } })).toMatchObject({
                name: 'Ann',
                deletedAt: null,
              })
              yield* call('DeletePerson', { id, revision: 2 })
              expect(yield* call('RestorePerson', { id, revision: 3 })).toMatchObject({ name: 'Ann', revision: 4 })
              yield* call('ForceDeletePerson', { id, revision: 4 })
            }).pipe(using(recoverable({})))
          }),
          database,
        ),
      slow,
    )

    it.live(
      'names the fields of a record that no longer fits, and changes nothing',
      () =>
        run(
          Effect.gen(function* () {
            const Old = recoverable({
              stage: oneOf('new', 'secret plan').default('new').editable(),
              phone: text.editable(),
              pin: oneOf('1', '2').default('2'),
            })
            const New = recoverable({
              stage: oneOf('new').default('new').editable(),
              phone: text.min(5).editable(),
              pin: oneOf('1').default('1'),
            })
            yield* createTables([Old])
            const id = 'person_1'
            const fields = { name: 'Sam', stage: 'secret plan', phone: '123' }
            yield* call('CreatePerson', { id, fields }).pipe(using(Old))
            const rows = Effect.gen(function* () {
              const { drizzle } = yield* Database
              return yield* drizzle.select().from(Old.definition.table)
            })
            const stored = yield* rows
            yield* Effect.gen(function* () {
              const on = { id, revision: 1 }
              for (const [operation, input] of [
                ['UpdatePerson', { ...on, changes: { name: 'Ann' } }],
                ['RenamePerson', { ...on, input: { name: 'Ann' } }],
                ['DeletePerson', on],
                ['RestorePerson', on],
                ['ForceDeletePerson', on],
              ] as const) {
                const failure = yield* Effect.flip(call(operation, input))
                expect({ ...failure }).toEqual({ _tag: 'InvalidRecord', model: 'Person', fields: ['stage', 'phone'] })
                expect(publicError(failure)).toEqual({ message: 'Something went wrong.' })
                expect(JSON.stringify(failure)).not.toMatch(/secret|123|pin/)
                // Somebody in another workspace does not even learn that it is there.
                expect(yield* tagOf(call(operation, input).pipe(as('ben')))).toBe('NotFound')
              }
            }).pipe(using(New))
            expect(yield* rows).toEqual(stored)
            // With a row that fits again, a private value outside the rules stops nothing.
            yield* execute(`UPDATE person SET stage = 'new', phone = '12345'`)
            const again = { id, revision: 1, changes: { name: 'Ann' } }
            expect(yield* call('UpdatePerson', again).pipe(using(New))).toMatchObject({ name: 'Ann' })
          }),
          database,
        ),
      slow,
    )

    it.live(
      'keeps a model apart from the log, whatever its names are',
      () => {
        const Last = model('Last', { seq: integer.editable(), result: text.editable(), stream: text.editable() })
        return run(
          Effect.gen(function* () {
            yield* createTables([Last])
            const made = yield* Last.create({ seq: 7, result: 'a', stream: 'b' })
            const next = yield* Last.update(made, { result: 'c' })
            expect(next).toMatchObject({ revision: 2, seq: 7, result: 'c', stream: 'b' })
            expect(yield* Last.update(next, { seq: 8 })).toMatchObject({ revision: 3, seq: 8, result: 'c' })
          }).pipe(using(Last as unknown as Person)),
          database,
        )
      },
      slow,
    )

    it.live(
      'never uses the ID of a deleted record again',
      () =>
        run(
          Effect.gen(function* () {
            yield* createTables([person({})])
            const create = call('CreatePerson', { id: 'person_1', fields: sam })
            yield* create
            expect(yield* tagOf(create)).toBe('PersonExists')
            yield* call('DeletePerson', { id: 'person_1', revision: 1 })
            expect(yield* tagOf(create)).toBe('PersonExists')
            expect(yield* tagOf(create.pipe(as('ben')))).toBe('PersonExists')
          }).pipe(using(person({}))),
          database,
        ),
      slow,
    )
  })
}
