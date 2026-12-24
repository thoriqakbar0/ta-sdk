import { AccessEvidence, publicError } from '@ta-sdk/core'
import { belongsTo, count, createTables, Database, datetime, expose, model, models, oneOf, text } from '@ta-sdk/db'
import { describe, expect, expectTypeOf, it } from '@effect/vitest'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import * as Logger from 'effect/Logger'
import * as Stream from 'effect/Stream'
import { as, databases, tagOf } from './databases.fixture.test.ts'

const Person = model('Person', {
  name: text.editable(),
  stage: oneOf('new', 'won').default('new').editable(),
  phone: text.min(5).optional().editable(),
  met: datetime.optional().editable(),
  pin: oneOf('1', '2').default('1'),
}).recoverable()
const Deal = model('Deal', { title: text.editable(), person: belongsTo(Person).editable() })
const list = [Person, Deal]

const app = models('Crm', list).pipe(
  Layer.provide(
    Layer.succeed(AccessEvidence, {
      resolve: (headers) => {
        const id = headers['x-actor'] ?? ''
        const grants = new Set(list.flatMap(({ definition }) => definition.operations))
        return Effect.succeed({ actor: { id, scope: id === 'ben' ? 'other' : 'team' }, grants })
      },
    }),
  ),
)
const execute = (statement: string) => Effect.flatMap(Database, (database) => database.execute(statement))

for (const [name, database] of databases) {
  const log: Array<string> = []
  const logged = Logger.layer([Logger.make(({ message }) => log.push([message].flat().join(' ')))])
  const migrated = Layer.effectDiscard(Effect.orDie(createTables(list))).pipe(Layer.provideMerge(database))
  const run = <A, E>(body: Effect.Effect<A, E, any>) =>
    body.pipe(as('ana'), Effect.provide(app), Effect.provide(migrated), Effect.provide(logged)) as Effect.Effect<A, E>
  const slow = 60_000

  describe(name, () => {
    it.live(
      'fails every read of a record that does not fit its model, and names it only in the log',
      () =>
        run(
          Effect.gen(function* () {
            const ann = yield* Person.create({ name: 'Ann' })
            const bob = yield* Person.create({ name: 'Bob', phone: '12345' })
            const cat = yield* Person.create({ name: 'Cat' })
            const deal = yield* Deal.create({ title: 'A', personId: bob.id })
            const other = yield* Deal.create({ title: 'B', personId: cat.id })
            yield* execute(`UPDATE person SET stage = 'secret plan' WHERE id = '${bob.id}'`)
            yield* execute(`UPDATE person SET stage = 'secret plan', phone = '123' WHERE id = '${cat.id}'`)

            const both = { fields: ['stage', 'phone'], ids: [bob.id, cat.id] }
            const onlyBob = { fields: ['stage'], ids: [bob.id] }
            const tools = expose(Person, ['find', 'list', 'first'])
            const tool = (at: number, input: object) => tools[at]!.run(input) as Effect.Effect<unknown, any, any>
            const reads: ReadonlyArray<readonly [string, Effect.Effect<unknown, any, any>, typeof both]> = [
              ['find', Person.find(bob.id), onlyBob],
              ['find in a query', Person.orderBy({ name: 'asc' }).find(bob.id), onlyBob],
              ['list', Person.list(), both],
              ['paginate', Person.paginate(), both],
              ['stream', Stream.runCollect(Person.stream()), both],
              ['first', Person.where({ name: 'Bob' }).first(), onlyBob],
              ['one linked record', Deal.with({ person: Person }).list(), both],
              ['linked records', Deal.with({ person: Person.with({ deals: Deal }) }).find(deal.id), onlyBob],
              ['exposed find', tool(0, { id: bob.id }), onlyBob],
              ['exposed list', tool(1, {}), both],
              ['exposed first', tool(2, { where: { name: 'Bob' } }), onlyBob],
            ]
            for (const [what, read, { fields, ids }] of reads) {
              log.length = 0
              const failure = yield* Effect.flip(read)
              expect({ ...failure }, what).toEqual({ _tag: 'InvalidRecord', model: 'Person', fields })
              expect(JSON.stringify(failure), what).not.toMatch(/secret|123|pin|person_/)
              expect(publicError(failure), what).toEqual({ message: 'Something went wrong.' })
              const text = log.join('\n')
              for (const id of [ann.id, bob.id, cat.id]) expect(text.includes(id), what).toBe(ids.includes(id))
              expect(text, what).toContain('stage')
              expect(text, what).not.toMatch(/secret|'123'|pin/)
            }

            // What reads none of them does not notice.
            expect(yield* Person.find(ann.id)).toEqual(ann)
            expect(yield* Person.where({ name: 'Ann' }).list()).toEqual([ann])
            expect((yield* Person.paginate({ limit: 1 })).items).toEqual([ann])
            expect(yield* Deal.find(other.id)).toEqual(other)
            expect(yield* Person.count()).toBe(3)
            expect(yield* Person.where({ name: 'Bob' }).exists()).toBe(true)
            expect(yield* Person.where({ name: 'Dan' }).exists()).toBe(false)
            expect(yield* Person.aggregate({ all: count() })).toEqual({ all: 3 })
            // Somebody in another workspace does not learn that it is there.
            expect(yield* tagOf(Person.find(bob.id).pipe(as('ben')))).toBe('NotFound')
            expect(yield* Person.list().pipe(as('ben'))).toEqual([])

            // A private value outside the rules stops nothing.
            yield* execute(`UPDATE person SET stage = 'new', phone = NULL, pin = '9'`)
            expect(yield* Person.list()).toHaveLength(3)
          }),
        ),
      slow,
    )

    it.live(
      'fails reads of deleted records, and of a moment or a required value that is missing',
      () =>
        run(
          Effect.gen(function* () {
            const ann = yield* Person.create({ name: 'Ann', met: new Date(0) })
            yield* execute(`UPDATE person SET met = 'some day'`)
            const invalid = { _tag: 'InvalidRecord', model: 'Person', fields: ['met'] }
            expect({ ...(yield* Effect.flip(Person.find(ann.id))) }).toEqual(invalid)
            expect({ ...(yield* Effect.flip(Person.list())) }).toEqual(invalid)
            expect({ ...(yield* Effect.flip(Person.update(ann, { name: 'An' }))) }).toEqual(invalid)

            yield* execute(`UPDATE person SET met = NULL`)
            const [gone] = yield* Effect.andThen(Person.delete(ann), Person.deleted.list())
            yield* execute(`UPDATE person SET stage = 'secret plan'`)
            for (const read of [Person.deleted.list(), Person.deleted.first(), Person.deleted.find(gone!.id)]) {
              const failure = yield* Effect.flip(read as Effect.Effect<unknown, { readonly _tag: string }, any>)
              expect({ ...failure }).toEqual({ ...invalid, fields: ['stage'] })
            }
            expect(yield* Person.deleted.count()).toBe(1)
            expect(yield* Person.list()).toEqual([])
          }),
        ),
      slow,
    )
  })
}

it('says in its types which reads can meet a record that does not fit', () => {
  type Fails<Read extends (...input: any) => Effect.Effect<any, any, any>> = Effect.Error<ReturnType<Read>>['_tag']
  expectTypeOf<Fails<typeof Deal.find>>().toEqualTypeOf<'AccessDenied' | 'NotFound' | 'InvalidRecord'>()
  expectTypeOf<Fails<typeof Deal.count>>().toEqualTypeOf<'AccessDenied'>()
  expectTypeOf<Fails<typeof Deal.exists>>().toEqualTypeOf<'AccessDenied'>()
  expectTypeOf<Extract<Fails<typeof Deal.aggregate>, 'InvalidRecord'>>().toEqualTypeOf<never>()
  expectTypeOf<Extract<Effect.Error<ReturnType<typeof Deal.create>>['_tag'], 'InvalidRecord'>>().toEqualTypeOf<never>()
})
