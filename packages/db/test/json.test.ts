import { expect, expectTypeOf, it } from '@effect/vitest'
import { AccessEvidence } from '@ta-sdk/core'
import { createTables, Database, expose, inspect, json, model, models } from '@ta-sdk/db'
import { Effect, Layer, Schema } from 'effect'
import { as, databases, tagOf } from './databases.fixture.test.ts'

const Shape = Schema.Struct({
  labels: Schema.Array(Schema.String.check(Schema.isMinLength(1))),
  scale: Schema.NullOr(Schema.Number),
})
const initial = { labels: ['Home'], scale: null }
const Draft = model('Draft', {
  body: json(Shape).default(initial).editable(),
  pinned: json(Shape).nullable().optional().editable(),
  notes: json(Shape).optional().readonly(),
  hidden: json(Shape).default({ labels: ['private'], scale: null }),
}).actions({
  save: { input: ['body'], set: (_, { body }) => ({ body }) },
  broken: { set: () => ({ body: { labels: [''], scale: null } }) },
})
initial.labels.push('About')

it('rejects schemas and modifiers that cannot round-trip', () => {
  // @ts-expect-error A Date is not a JSON value.
  expect(() => json(Schema.Date)).toThrow(/plain JSON/)
  // @ts-expect-error Encoded and decoded values must agree.
  expect(() => json(Schema.NumberFromString)).toThrow(/plain JSON/)
  // @ts-expect-error Only .nullable() can allow top-level null.
  expect(() => json(Schema.NullOr(Shape))).toThrow(/nullable/)
  expect(() => json(Schema.Struct({ text: Schema.Trim }))).toThrow(/plain JSON/)
  // @ts-expect-error Equality on stored JSON text depends on key order.
  expect(() => json(Shape).unique()).toThrow(/unique/)
  expect(() => json(Shape).default({ labels: [''], scale: null })).toThrow(/default/)
  expect(() => json(Shape).default({ ...initial, extra: 1 } as typeof initial)).toThrow(/default/)
  for (const scale of [NaN, Infinity, -0]) {
    expect(() => json(Shape).default({ labels: [], scale })).toThrow(/default/)
  }
})

it('outlines JSON inputs as incomplete and omits private data and JSON filters', () => {
  const report = inspect(Draft)
  expect(report.fields['body']).toMatchObject({ type: 'json', default: { labels: ['Home'], scale: null } })
  expect(report.operations['list']!.filters).not.toContain('body')
  const [create, save] = expose(Draft, ['create', 'save'])
  for (const operation of [create!, save!]) {
    expect(operation.outline).toMatchObject({ undescribed: true, input: { body: { type: 'json' } } })
    expect(JSON.stringify(operation)).not.toMatch(/hidden|private/)
    expect(JSON.stringify(operation.input)).toContain('labels')
  }
})

const app = models('Studio', [Draft]).pipe(Layer.provide(Layer.succeed(AccessEvidence, {
  resolve: () => Effect.succeed({
    actor: { id: 'ana', scope: 'team' },
    grants: new Set(Draft.definition.operations),
  }),
})))

for (const [name, database] of databases) {
  const tables = Layer.effectDiscard(createTables([Draft])).pipe(Layer.provideMerge(database))
  it.live(`${name} saves JSON, rejects bad changes and reports corrupt rows`, () =>
    Effect.gen(function* () {
      const draft = yield* Draft.create({})
      expectTypeOf(draft.body).toEqualTypeOf<typeof Shape.Type>()
      expect(draft).toMatchObject({ body: { labels: ['Home'], scale: null }, pinned: null })
      expect(draft).not.toHaveProperty('notes')
      expect(draft).not.toHaveProperty('hidden')

      const labels = draft.body.labels as string[]
      labels.push('Changed')

      expect((yield* Draft.create({})).body.labels).toEqual(['Home'])
      const body = { labels: ['Pricing'], scale: 1.25 }
      const saved = yield* draft.save({ body })
      expect((yield* Draft.find(saved.id)).body).toEqual(body)
      const pinned = yield* Draft.update(saved, { pinned: body })
      expect((yield* Draft.find(saved.id)).pinned).toEqual(body)
      const cleared = yield* Draft.update(pinned, { pinned: null })
      expect((yield* Draft.find(saved.id)).pinned).toBeNull()
      expect(yield* tagOf(cleared.broken())).toBe('InvalidChange')
      // @ts-expect-error A label is a string.
      const bad = yield* Effect.flip(Draft.create({ body: { labels: [false], scale: null } }))
      expect(bad).toMatchObject({ _tag: 'InvalidInput', issue: expect.stringContaining('body.labels.0') })
      // @ts-expect-error body is not nullable.
      expect(yield* tagOf(Draft.create({ body: null }))).toBe('InvalidInput')
      // @ts-expect-error JSON fields are not comparable.
      expect(yield* tagOf(Draft.where({ body }).list())).toBe('InvalidInput')
      // @ts-expect-error JSON fields are not sortable.
      expect(yield* tagOf(Draft.orderBy({ body: 'asc' }).list())).toBe('InvalidInput')
      const db = yield* Database
      const corrupt = ['{', 'null', '{"labels":[1],"scale":null}', '{"labels":[],"scale":null,"other":1}']
      for (const text of corrupt) {
        yield* db.execute(`UPDATE draft SET pinned = '${text}' WHERE id = '${saved.id}'`)
        const failure = yield* Effect.flip(Draft.find(saved.id))
        expect(failure).toMatchObject({ _tag: 'InvalidRecord', fields: ['pinned'] })
        expect(yield* tagOf(cleared.save({ body }))).toBe('InvalidRecord')
      }
    }).pipe(as('ana'), Effect.provide(app), Effect.provide(tables)), 60_000)
}
