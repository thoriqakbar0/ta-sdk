import { publicError } from '@ta-sdk/core'
import {
  belongsTo,
  datetime,
  expose,
  integer,
  itself,
  MissingReference,
  model,
  NotUnique,
  number,
  oneOf,
  Operations,
  StillReferenced,
  text,
} from '@ta-sdk/db'
import { expect, it } from '@effect/vitest'
import * as Effect from 'effect/Effect'
import * as Schema from 'effect/Schema'

const Note = model('Note', { body: text.default('empty').editable() }).actions({
  clear: { set: { body: '' } },
  edit: { input: { body: text.optional() }, set: (_, { body }) => ({ body }) },
})

it('refuses to expose what the model does not have', () => {
  // @ts-expect-error a misspelled operation
  expect(() => expose(Note, ['clera'])).toThrow('Note.clera cannot be exposed')
  // @ts-expect-error a field is not an operation
  expect(() => expose(Note, ['body'])).toThrow('Note.body cannot be exposed')
  // @ts-expect-error a member of the model that callers cannot run
  expect(() => expose(Note, ['actions'])).toThrow('Note.actions cannot be exposed')
  // @ts-expect-error a name every object inherits
  expect(() => expose(Note, ['toString'])).toThrow('Note.toString cannot be exposed')
  expect(() => expose(Note, ['clear', 'clear'])).toThrow('Note.clear is exposed twice')
})

it('describes defaults and input that may be left out', () => {
  const [create, clear, edit] = expose(Note, ['create', 'clear', 'edit'])
  expect(create?.input).toMatchObject({
    properties: { body: { description: 'Starts as "empty" when left out.' } },
  })
  expect(clear?.input['required']).toEqual(['id', 'revision'])
  expect(clear?.input['properties']).not.toHaveProperty('input')
  expect(edit?.input['required']).toEqual(['id', 'revision'])
  expect(edit?.input['properties']).toHaveProperty('input')
})

it('explains links between models, and names no private one', () => {
  const Page = model('Page', { note: belongsTo(Note).editable() })
  const [create, remove] = expose(Page, ['create', 'delete'])
  expect(create?.input).toMatchObject({
    properties: { noteId: { description: 'The id of a Note record.' } },
  })
  expect(create?.failures.map(({ code }) => code)).toContain('MissingReference')
  expect(remove?.failures.map(({ code }) => code)).toContain('StillReferenced')

  const refusal = { model: 'Page', field: 'noteId' }
  expect(publicError(new MissingReference(refusal))).toMatchObject({ detail: 'noteId' })
  // The agent did not send a private field, so it is not told to fix its input.
  for (const failure of [
    new MissingReference({ model: 'Page' }),
    new NotUnique({ model: 'Page', fields: [] }),
  ]) {
    const shown = publicError(failure)
    expect(shown).not.toHaveProperty('detail')
    expect(shown.next).toBe('Do not retry. Tell whoever runs this app.')
  }
  const kept = new StillReferenced({ model: 'Note', by: ['Page'] })
  expect(publicError(kept)).toMatchObject({ code: 'StillReferenced', detail: 'Page' })
})

it('sends the limits of a number', () => {
  const Seat = model('Seat', {
    row: integer.min(1).max(5).editable(),
    price: number.min(0.5).nullable().editable(),
  })
  const [create] = expose(Seat, ['create'])
  expect(create?.input).toMatchObject({
    properties: { row: { minimum: 1, maximum: 5 }, price: { minimum: 0.5 } },
  })
})

it.effect('takes only a full moment for a date, so no other one is stored', () => {
  const Visit = model('Visit', { at: datetime.nullable().editable() }).actions({
    move: { input: Schema.Struct({ to: Schema.Array(Schema.Date) }), set: (_, { to }) => ({ at: to[0] ?? null }) },
  })
  const [create, move] = expose(Visit, ['create', 'move'])
  const ran: Array<unknown> = []
  const operations = {
    call: (_: string, input: any) =>
      Effect.sync(() => {
        ran.push(input.fields?.at ?? input.input?.to?.[0])
        return { reply: {} }
      }),
  }
  return Effect.gen(function* () {
    const version = { id: 'visit_1', revision: 1 }
    const wrong = ['2026-02-30T00:00:00Z', 'May 6', '2026-05-06', '2026-05-06T10:00:00', '2026-05-06T24:00:00Z', '1']
    for (const at of wrong) {
      expect(yield* Effect.flip(create!.run({ at }))).toMatchObject({
        _tag: 'InvalidInput',
        issue: expect.stringMatching(/^at: /),
      })
      expect(yield* Effect.flip(move!.run({ ...version, input: { to: [at] } }))).toMatchObject({
        issue: expect.stringMatching(/^input\.to\.0: /),
      })
    }
    expect(ran).toEqual([])
    yield* create!.run({ at: '2024-02-29T09:30:00.120+02:00' })
    yield* create!.run({ at: '2026-05-06T10:00Z' })
    yield* move!.run({ ...version, input: { to: ['2026-05-06T10:00:00Z'] } })
    const ten = new Date('2026-05-06T10:00:00.000Z')
    expect(ran).toEqual([new Date('2024-02-29T07:30:00.120Z'), ten, ten])
    yield* create!.run({ at: null })
  }).pipe(Effect.provideService(Operations, operations))
})

it('outlines each operation as facts a page can draw from, and nothing private', () => {
  const Company = model('Company', { name: text.editable() })
  const Deal = model('Deal', {
    title: text.min(2).max(80).editable(),
    company: belongsTo(Company).nullable().editable(),
    stage: oneOf('open', 'won').default('open').readonly(),
    score: integer.default(7),
  }).actions({
    win: { set: { stage: 'won', score: 99 } },
    rename: { set: ['title'] },
  })
  const [create, update, remove, list, win, rename] = expose(Deal, ['create', 'update', 'delete', 'list', 'win', 'rename'])
  const title = { type: 'text', nullable: false, min: 2, max: 80 }
  const companyId = { type: 'id', nullable: true, of: 'Company' }
  const stage = { type: 'oneOf', nullable: false, choices: ['open', 'won'] }
  const deal = { model: 'Deal', fields: { title, companyId, stage } }

  expect(create?.outline).toEqual({
    ...deal,
    key: 'create',
    input: { title: { ...title, required: true }, companyId: { ...companyId, required: true } },
  })
  expect(update?.outline?.input).toEqual({
    title: { ...title, required: false },
    companyId: { ...companyId, required: false },
  })
  expect(remove?.outline).toEqual({ ...deal, key: 'delete' })
  expect(list?.outline).toEqual({ ...deal, key: 'list' })
  expect(win?.outline).toEqual({ ...deal, key: 'win', sets: { stage: 'won' } })
  expect(rename?.outline).toEqual({ ...deal, key: 'rename', input: { title: { ...title, required: true } } })
})

it('outlines the link that decides which branch a record is in, and none for a model that follows no tree', () => {
  const Unit = model('Unit', { name: text.editable(), parent: belongsTo(itself).nullable().default(null).editable() })
    .access({ within: 'parent' })
  const Project = model('Project', { title: text.editable(), unit: belongsTo(Unit).editable() }).access({ within: 'unit' })
  const Product = model('Product', { name: text.editable(), unit: belongsTo(Unit).editable() })
  const links = [Unit, Project, Product].map((one) =>
    expose(one, ['list', 'create', 'delete']).map(({ outline }) => outline!.within),
  )
  expect(links).toEqual([Array(3).fill('parentId'), Array(3).fill('unitId'), Array(3).fill(undefined)])
  expect(expose(Product, ['list'])[0]!.outline).not.toHaveProperty('within')
})

it('outlines the simple fields of an Effect Schema, and says when there is more to it', () => {
  const outlineOf = (input: Schema.Codec<any, any>) => {
    const actions = { plan: { input, set: () => ({ note: 'x' }) } }
    const Visit = model('Visit', { note: text.editable() }).actions(actions)
    const [plan] = expose(Visit, ['plan'])
    // As a page gets it: through JSON.
    const { input: outlined, undescribed } = JSON.parse(JSON.stringify(plan!.outline))
    return { input: outlined, undescribed }
  }
  const plain = { nullable: false, required: true }
  const simple = Schema.Struct({
    reason: Schema.String.check(Schema.isMinLength(3), Schema.isMaxLength(200)),
    code: Schema.String.check(Schema.isPattern(/^[A-Z]+$/)),
    guests: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 8 })),
    price: Schema.NullOr(Schema.Number.check(Schema.isGreaterThan(0))),
    at: Schema.Date,
    isUrgent: Schema.optionalKey(Schema.Boolean),
    room: Schema.optional(Schema.NullOr(Schema.Literals(['red', 'blue']))),
    // A caller sends this one as text.
    size: Schema.NumberFromString,
  })
  expect(outlineOf(simple)).toEqual({
    input: {
      reason: { ...plain, type: 'text', min: 3, max: 200 },
      code: { ...plain, type: 'text' },
      guests: { ...plain, type: 'integer', min: 1, max: 8 },
      price: { ...plain, type: 'number', nullable: true },
      at: { ...plain, type: 'datetime' },
      isUrgent: { ...plain, type: 'boolean', required: false },
      room: { type: 'oneOf', nullable: true, required: false, choices: ['red', 'blue'] },
      size: { ...plain, type: 'text' },
    },
  })
  const name = { name: { ...plain, type: 'text' } }
  const parts = [Schema.Array(Schema.String), Schema.Struct({ x: Schema.String }), Schema.Literals([1, 2])]
  for (const part of parts) {
    const both = Schema.Struct({ name: Schema.String, part })
    expect(outlineOf(both)).toEqual({ input: name, undescribed: true })
  }
  const either = Schema.Union([Schema.Struct({ a: Schema.String }), Schema.Struct({ b: Schema.String })])
  expect(outlineOf(either)).toEqual({ undescribed: true })
  expect(outlineOf(Schema.Record(Schema.String, Schema.String))).toEqual({ input: {}, undescribed: true })
})
