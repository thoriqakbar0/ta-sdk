import { AccessEvidence, error, RequestHeaders } from '@ta-sdk/core'
import {
  boolean,
  count,
  createTables,
  date,
  datetime,
  email,
  inspect,
  integer,
  model,
  models,
  number,
  oneOf,
  text,
  url,
} from '@ta-sdk/db'
import { expect, it } from '@effect/vitest'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import * as Stream from 'effect/Stream'
import * as Schema from 'effect/Schema'
import { databases, tagOf } from './databases.fixture.test.ts'

const AlreadyArchived = error('AlreadyArchived', 'This contact is already archived.')
const Quiet = error('Quiet', { fields: { reason: Schema.String } })
/** Its identifier differs from the code callers get. */
class Named extends Schema.TaggedError<Named>('app/Named')('Named', {}) {}

const Contact = model('Contact', {
  name: text.min(2).max(100).editable(),
  email: email.unique().editable(),
  note: text.optional(),
  archived: boolean.default(false).readonly(),
}).actions({
  archive: {
    errors: [AlreadyArchived, Quiet, Named],
    *run(contact) {
      if (contact.archived) return yield* AlreadyArchived()
      return { archived: true }
    },
  },
  restore: { set: { archived: false } },
  rename: { set: ['name'] },
  remark: {
    input: { note: text.min(1), by: text.optional() },
    set: (_, { note }) => ({ note }),
  },
})

it('prints what a model does', () => {
  expect(`\n${inspect(Contact)}\n`).toBe(`
Contact
  name      text of 2 to 100 characters, callers read and set it
  email     email, unique, callers read and set it
  note      text, optional, private to the server
  archived  boolean, starts as false, callers read it

create needs the grant CreateContact
  takes    name (text of 2 to 100 characters), email (email)
  changes  name, email
  fails    AccessDenied, InvalidInput, NotFound (only if a repeat finds a record you no longer see), NotUnique

update needs the grant UpdateContact
  takes    the record you read, name (text of 2 to 100 characters, optional), email (email, optional)
  changes  name, email
  fails    AccessDenied, InvalidInput, NotFound, Conflict, InvalidRecord, NotUnique

delete needs the grant DeleteContact
  takes    the record you read
  fails    AccessDenied, InvalidInput, NotFound, Conflict, InvalidRecord, StillReferenced (only if other records point here)

find needs the grant FindContact
  takes    id (Contact ID)
  fails    AccessDenied, NotFound, InvalidRecord

list needs the grant ListContact
  takes    where and orderBy on id, revision, createdAt, updatedAt, name, email, archived
  fails    AccessDenied, InvalidInput, InvalidRecord

paginate needs the grant ListContact
  takes    where and orderBy on id, revision, createdAt, updatedAt, name, email, archived, limit (integer of 1 to 250, optional), after (text, optional), page (integer of at least 1, optional)
  fails    AccessDenied, InvalidInput, InvalidRecord

stream needs the grant ListContact
  takes    where and orderBy on id, revision, createdAt, updatedAt, name, email, archived
  fails    AccessDenied, InvalidInput, InvalidRecord

first needs the grant ListContact
  takes    where and orderBy on id, revision, createdAt, updatedAt, name, email, archived
  fails    AccessDenied, InvalidInput, NotFound, InvalidRecord

count needs the grant ListContact
  takes    where and orderBy on id, revision, createdAt, updatedAt, name, email, archived
  fails    AccessDenied, InvalidInput

exists needs the grant ListContact
  takes    where and orderBy on id, revision, createdAt, updatedAt, name, email, archived
  fails    AccessDenied, InvalidInput

aggregate needs the grant ListContact
  takes    where and orderBy on id, revision, createdAt, updatedAt, name, email, archived
  gives    count, sum and avg of revision; min and max of revision, createdAt, updatedAt; each with its own where
  fails    AccessDenied, InvalidInput, SumTooLarge

archive needs the grant ArchiveContact
  takes    the record you read
  changes  whatever its \`run\` function returns
  fails    AccessDenied, InvalidInput, NotFound, Conflict, InvalidRecord, NotUnique, InvalidChange, AlreadyArchived "This contact is already archived.", Quiet, Named

restore needs the grant RestoreContact
  takes    the record you read
  changes  archived to false
  fails    AccessDenied, InvalidInput, NotFound, Conflict, InvalidRecord

rename needs the grant RenameContact
  takes    the record you read, name (text of 2 to 100 characters)
  changes  name
  fails    AccessDenied, InvalidInput, NotFound, Conflict, InvalidRecord

remark needs the grant RemarkContact
  takes    the record you read, note (text of at least 1 character), by (text, optional)
  changes  whatever its \`set\` function returns
  fails    AccessDenied, InvalidInput, NotFound, Conflict, InvalidRecord, NotUnique, InvalidChange
`)
})

it('gives the same facts as plain data', () => {
  const { operations, ...rest } = JSON.parse(JSON.stringify(inspect(Contact)))
  expect(rest).toMatchObject({
    model: 'Contact',
    fields: {
      name: { type: 'text', min: 2, max: 100, access: 'editable', unique: false, optional: false },
      archived: { type: 'boolean', access: 'readonly', default: false },
    },
  })
  expect(operations.remark).toMatchObject({
    grant: 'RemarkContact',
    onRecord: true,
    input: { note: { type: 'text', min: 1, required: true }, by: { type: 'text', required: false } },
    changes: { decidedBy: 'set' },
  })
  expect(operations.archive.failures.slice(-3)).toEqual([
    { code: 'AlreadyArchived', message: 'This contact is already archived.' },
    { code: 'Quiet' },
    { code: 'Named' },
  ])
})

it('says what each field type allows, the same in text and data', () => {
  const start = new Date('2026-01-01T00:00:00.000Z')
  const Event = model('Event', {
    seats: integer.min(1).max(9).editable(),
    price: number.min(0.5).default(1).editable(),
    site: url.max(80).optional().editable(),
    day: date.nullable().editable(),
    opens: datetime.default(start).readonly(),
    kind: oneOf('talk', 'party').nullable().optional().editable(),
  }).actions({
    reopen: { set: { opens: start, day: null } },
    move: { input: { to: date, seats: integer.min(1).nullable() }, set: (_, { to }) => ({ day: to }) },
  })
  const inspection = inspect(Event)
  // The result is a copy, so changing it changes nothing in the app.
  ;(inspect(Event).fields['kind']?.choices as Array<string>).push('other')
  const [fields, create] = String(inspection).split('\n\n')
  expect(`\n${fields}\n`).toBe(`
Event
  seats  integer of 1 to 9, callers read and set it
  price  number of at least 0.5, starts as 1, callers read and set it
  site   url of at most 80 characters, optional, callers read and set it
  day    date or null, callers read and set it
  opens  datetime, starts as "2026-01-01T00:00:00.000Z", callers read it
  kind   one of "talk", "party" or null, optional, starts as null, callers read and set it
`)
  expect(create).toContain('day (date or null), kind (one of "talk", "party" or null, optional)')
  expect(String(inspection)).toContain('day to null, opens to "2026-01-01T00:00:00.000Z"')
  expect(String(inspection)).toContain('to (date), seats (integer of at least 1 or null)')

  expect(JSON.parse(JSON.stringify(inspection))).toEqual({ ...inspection })
  expect(inspection.fields).toMatchObject({
    seats: { type: 'integer', min: 1, max: 9, nullable: false },
    opens: { type: 'datetime', default: '2026-01-01T00:00:00.000Z' },
    kind: { type: 'oneOf', choices: ['talk', 'party'], nullable: true, optional: true, default: null },
  })
  expect(inspection.operations['reopen']?.changes).toEqual({
    to: { opens: '2026-01-01T00:00:00.000Z', day: null },
  })
})

it('names no failure a model cannot have, and describes an Effect Schema input', () => {
  const Note = model('Note', { body: text.min(5).min(2).editable() }).actions({
    repeat: {
      input: Schema.Struct({ times: Schema.NumberFromString }),
      set: ({ body }, { times }) => ({ body: body.repeat(times) }),
    },
  })
  const { fields, operations } = inspect(Note)
  expect(fields['body']?.min).toBe(5)
  expect(JSON.stringify(operations)).not.toContain('NotUnique')
  expect(operations['repeat']).toMatchObject({
    inputAsJson: { properties: { times: { type: 'string' } }, additionalProperties: false },
  })
})

it('includes the named parts of an Effect Schema input', () => {
  const Address = Schema.Struct({ city: Schema.String }).annotate({ identifier: 'Address' })
  const Shop = model('Shop', { name: text.editable() }).actions({
    move: { input: Schema.Struct({ to: Address }), set: (_, { to }) => ({ name: to.city }) },
  })
  expect(inspect(Shop).operations['move']?.inputAsJson).toMatchObject({
    properties: { to: { $ref: '#/$defs/Address' } },
    $defs: { Address: { properties: { city: { type: 'string' } } } },
  })
})

it.live(
  'names the grant each operation really checks',
  () => {
    const { operations } = inspect(Contact)
    const call = {
      create: { name: 'Sam', email: 'other@example.com' },
      rename: { name: 'Sarah' },
      remark: { note: 'hi' },
    } as Record<string, object | undefined>
    // The caller's header holds the only grant they have.
    const evidence = Layer.succeed(AccessEvidence, {
      resolve: (headers) =>
        Effect.succeed({ actor: { id: 'ana' }, grants: new Set([headers['x-grant'] ?? '']) }),
    })
    const app = models('Crm', [Contact]).pipe(Layer.provide(evidence))
    return Effect.gen(function* () {
      const only = (grant: string) => Effect.provideService(RequestHeaders, { 'x-grant': grant })
      for (const [name, { grant }] of Object.entries(operations)) {
        const record: any = yield* Contact.create({
          name: 'Sam',
          email: `${name.toLowerCase()}@example.com`,
        }).pipe(only('CreateContact'))
        const run = (): Effect.Effect<unknown, any, any> => {
          if (name === 'create') return Contact.create(call['create'] as never)
          if (name === 'update') return Contact.update(record, { name: 'Sue' })
          if (name === 'delete') return Contact.delete(record)
          if (name === 'find') return Contact.find(record.id)
          if (name === 'list') return Contact.list()
          if (name === 'paginate') return Contact.paginate()
          if (name === 'stream') return Stream.runDrain(Contact.stream())
          if (name === 'first') return Contact.first()
          if (name === 'count') return Contact.count()
          if (name === 'exists') return Contact.exists()
          if (name === 'aggregate') return Contact.aggregate({ all: count() })
          return record[name](call[name])
        }
        for (const { grant: other } of Object.values(operations)) {
          if (other !== grant) expect(yield* tagOf(run().pipe(only(other)))).toBe('AccessDenied')
        }
        yield* run().pipe(only(grant))
      }
    }).pipe(
      Effect.provide(app),
      Effect.provide(Layer.effectDiscard(Effect.orDie(createTables([Contact])))),
      Effect.provide(databases[0]![1]),
    )
  },
  30_000,
)
