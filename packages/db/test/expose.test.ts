import { publicError } from '@ta-sdk/core'
import { belongsTo, expose, MissingReference, model, StillReferenced, text } from '@ta-sdk/db'
import { expect, it } from '@effect/vitest'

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
  expect(publicError(new MissingReference({ model: 'Page' }))).not.toHaveProperty('detail')
  const kept = new StillReferenced({ model: 'Note', by: ['Page'] })
  expect(publicError(kept)).toMatchObject({ code: 'StillReferenced', detail: 'Page' })
})
