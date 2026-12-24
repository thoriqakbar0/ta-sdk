import { AccessEvidence, error, type ExposedOperation } from '@ta-sdk/core'
import {
  boolean,
  createTables,
  datetime,
  email,
  expose,
  model,
  models,
  text,
} from '@ta-sdk/db'
import { mcp } from '@ta-sdk/interop/mcp'
import { describe, expect, it } from '@effect/vitest'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import * as McpProtocol from 'effect/ai/McpProtocol'
import * as McpTest from 'effect/ai/McpTest'
import * as Schema from 'effect/Schema'
import { databases } from '../../db/test/databases.fixture.test.ts'

const AlreadyArchived = error('AlreadyArchived', {
  message: 'This contact is already archived.',
  next: 'Leave it as it is.',
  fields: { by: Schema.String },
})
const ScoreTooLow = error('ScoreTooLow', { fields: { score: Schema.String } })

const Contact = model('Contact', {
  name: text.min(2).max(100).editable(),
  email: email.unique().editable(),
  met: datetime.optional().editable(),
  archived: boolean.default(false).readonly(),
  riskScore: text.default('risk-default').unique(),
}).actions({
  archive: {
    errors: [AlreadyArchived],
    *run(contact) {
      if (contact.archived) return yield* AlreadyArchived({ by: 'secret-admin' })
      return { archived: true }
    },
  },
  rename: { set: ['name'] },
  flag: { set: { archived: true, riskScore: 'risk-high' } },
  score: { errors: [ScoreTooLow], run: () => ScoreTooLow({ score: 'risk-low' }) },
  spoil: { run: () => Effect.succeed({ riskScore: null as never }) },
  crash: { run: () => Effect.die(new Error('risk-crash')) },
  meet: {
    input: Schema.Struct({ at: Schema.Date }),
    set: (_, { at }) => ({ met: at }),
  },
})

const Tools = mcp('Crm', [
  expose(Contact, [
    'create', 'find', 'list', 'update', 'archive', 'rename', 'flag', 'score', 'spoil', 'crash', 'meet', 'aggregate',
  ]),
])

/** What each caller may do right now. A test changes it to grant or revoke. */
const makeApp = () => {
  const every = ['Create', 'Find', 'List', 'Update', 'Delete', 'Archive', 'Rename', 'Flag', 'Score']
  const all = [...every, 'Spoil', 'Crash', 'Meet'].map((verb) => `${verb}Contact`)
  const grants = new Map([
    ['ana', new Set(all)],
    ['ben', new Set(all)],
    ['eve', new Set(['FindContact'])],
  ])
  const evidence = Layer.succeed(AccessEvidence, {
    resolve: ({ token = '' }) => {
      const held = grants.get(token)
      return Effect.succeed(held && { actor: { id: token }, grants: held })
    },
  })
  return { grants, app: models('Crm', [Contact]).pipe(Layer.provide(evidence)) }
}

/** A real MCP client whose server acts as the holder of this token. */
const connect = Effect.fn(function* (token: string) {
  const client = yield* McpTest.makeClient(Tools.layer({ headers: { token } }), {
    protocols: [McpProtocol.v2025_11_25],
  })
  const call = (name: string, input: Record<string, unknown> = {}) =>
    Effect.map(client.callTool({ name, arguments: input }), (result) => {
      const [block] = result.content
      // Clients that read only the text must see the same thing.
      expect(block?.type === 'text' && JSON.parse(block.text)).toEqual(result.structuredContent)
      return { refused: result.isError, data: result.structuredContent as any }
    })
  return { client, call }
})

const sam = { name: 'Sam', email: 'sam@example.com' }

for (const [database, layer] of databases) {
  const run = <A, E>(
    test: (grants: Map<string, Set<string>>) => Effect.Effect<A, E, any>,
  ) => {
    const { grants, app } = makeApp()
    const tables = Layer.effectDiscard(Effect.orDie(createTables([Contact])))
    return Effect.suspend(() => test(grants)).pipe(
      Effect.scoped,
      Effect.provide(app.pipe(Layer.provideMerge(tables), Layer.provide(layer))),
    ) as Effect.Effect<A, E>
  }
  const slow = 30_000

  describe(database, () => {
    it.live('creates, finds, lists and changes a record, given only JSON', () =>
      run(() =>
        Effect.gen(function* () {
          const { call } = yield* connect('ana')
          const met = '2026-01-02T03:04:05.000Z'
          const { data: made, refused } = yield* call('CreateContact', { ...sam, met })
          expect(refused).toBe(false)
          expect(made).toMatchObject({ ...sam, met, revision: 1, archived: false })
          expect(yield* call('FindContact', { id: made.id })).toMatchObject({ data: made })
          expect((yield* call('ListContact')).data).toEqual({ items: [made], hasMore: false, nextCursor: null })

          const { id } = made
          const updated = yield* call('UpdateContact', { id, revision: 1, changes: { name: 'Sue' } })
          expect(updated.data).toMatchObject({ name: 'Sue', email: sam.email, revision: 2 })
          const later = '2026-05-06T00:00:00.000Z'
          const moved = yield* call('MeetContact', { id, revision: 2, input: { at: later } })
          expect(moved.data).toMatchObject({ met: later, revision: 3 })
          const archived = yield* call('ArchiveContact', { id, revision: 3 })
          expect(archived.data).toMatchObject({ archived: true, revision: 4 })
        }),
      ), slow)

    it.live('adds up for an agent, and refuses what it may not see', () =>
      run(() =>
        Effect.gen(function* () {
          const { call } = yield* connect('ana')
          const met = '2026-01-02T03:04:05.000Z'
          yield* call('CreateContact', { ...sam, met })
          const all = { kind: 'count' }
          const aggregates = { all, sues: { ...all, where: { name: 'Sue' } }, met: { kind: 'min', field: 'met' } }
          expect(yield* call('AggregateContact', { aggregates })).toEqual({
            refused: false,
            data: { all: 1, sues: 0, met },
          })
          for (const one of [{ kind: 'max', field: 'riskScore' }, { ...all, where: { riskScore: 'risk-default' } }]) {
            const refusal = yield* call('AggregateContact', { aggregates: { one } })
            expect(refusal).toMatchObject({ refused: true, data: { code: 'InvalidInput' } })
          }
          const { call: asEve } = yield* connect('eve')
          expect(yield* asEve('AggregateContact', { aggregates })).toMatchObject({ data: { code: 'AccessDenied' } })
        }),
      ), slow)

    it.live('explains each refusal, and writes nothing', () =>
      run(() =>
        Effect.gen(function* () {
          const { call } = yield* connect('ana')
          const { data: made } = yield* call('CreateContact', sam)
          const { id } = made

          expect(yield* call('CreateContact', { name: 'S', email: 'x', riskScore: 'mine' })).toEqual({
            refused: true,
            data: {
              code: 'InvalidInput',
              message: 'The input does not fit this operation.',
              detail: [
                'riskScore: Not accepted here',
                'name: Expected a string with at least 2 code points',
                'email: Expected an email address such as sam@example.com',
              ].join('\n'),
              next: 'Fix what `detail` names, then call again.',
            },
          })
          const nested = yield* call('RenameContact', { id, revision: 1, input: { name: 'S' } })
          expect(nested.data.detail).toBe('input.name: Expected a string with at least 2 code points')
          expect((yield* call('RenameContact', { id })).data.detail).toBe(
            'revision: Missing key\ninput: Missing key',
          )
          expect((yield* call('ListContact', { page: 5 })).data.detail).toBe('page: Not accepted here')

          expect((yield* call('FindContact', { id: 'contact_none' })).data).toMatchObject({
            code: 'NotFound',
            next: expect.any(String),
          })
          yield* call('RenameContact', { id, revision: 1, input: { name: 'Sue' } })
          expect((yield* call('ArchiveContact', { id, revision: 1 })).data).toEqual({
            code: 'Conflict',
            message: 'The record changed since you read it.',
            next: 'Read it again, among the deleted ones if it was deleted, then retry with its new revision.',
          })
          yield* call('ArchiveContact', { id, revision: 2 })
          expect((yield* call('ArchiveContact', { id, revision: 3 })).data).toEqual({
            code: 'AlreadyArchived',
            message: 'This contact is already archived.',
            next: 'Leave it as it is.',
          })
          expect((yield* call('FindContact', { id })).data).toMatchObject({ name: 'Sue', revision: 3 })
        }),
      ), slow)

    it.live('checks the grant of the server\'s caller on every call', () =>
      run((grants) =>
        Effect.gen(function* () {
          const ana = yield* connect('ana')
          const { data: made } = yield* ana.call('CreateContact', sam)
          const denied = {
            refused: true,
            data: {
              code: 'AccessDenied',
              message: 'You may not run this operation.',
              next: 'Do not retry. Ask whoever runs this app to allow it.',
            },
          }
          const eve = yield* connect('eve')
          expect(yield* eve.call('ArchiveContact', { id: made.id, revision: 1 })).toEqual(denied)
          expect(yield* (yield* connect('stranger')).call('ListContact')).toEqual(denied)
          // Records of another owner look like records that do not exist.
          const ben = yield* connect('ben')
          expect((yield* ben.call('FindContact', { id: made.id })).data.code).toBe('NotFound')

          for (const claim of [{ token: 'ana' }, { headers: { token: 'ana' } }, { actor: 'ana' }]) {
            const claimed = yield* eve.call('ArchiveContact', { id: made.id, revision: 1, ...claim })
            expect(claimed.data.code).toBe('InvalidInput')
          }

          const first = yield* ana.call('RenameContact', { id: made.id, revision: 1, input: { name: 'Sue' } })
          expect(first.refused).toBe(false)
          grants.get('ana')!.delete('RenameContact')
          expect(
            yield* ana.call('RenameContact', { id: made.id, revision: 2, input: { name: 'Sam' } }),
          ).toEqual(denied)
          expect((yield* ana.call('FindContact', { id: made.id })).data.name).toBe('Sue')
        }),
      ), slow)

    it.live('never sends private fields, codes, values or causes', () =>
      run(() =>
        Effect.gen(function* () {
          const { client, call } = yield* connect('ana')
          const { data: made } = yield* call('CreateContact', sam)
          const seen: Array<unknown> = [yield* client.listTools(), made]
          const id = made.id
          for (const name of ['ScoreContact', 'CrashContact']) {
            const { data, refused } = yield* call(name, { id, revision: 1 })
            expect(refused).toBe(true)
            expect(data).toEqual({ message: 'Something went wrong.' })
          }
          // The private default is unique, so a second record clashes on a field nobody may see.
          const clash = yield* call('CreateContact', { ...sam, email: 'other@example.com' })
          expect(clash.data.code).toBe('NotUnique')
          expect(clash.data).not.toHaveProperty('detail')
          seen.push(clash, yield* call('SpoilContact', { id, revision: 1 }))
          expect(seen.at(-1)).toMatchObject({ data: { code: 'InvalidChange' } })
          seen.push(yield* call('FlagContact', { id, revision: 1 }))
          expect(seen.at(-1)).toMatchObject({ data: { archived: true, revision: 2 } })
          seen.push(yield* call('ArchiveContact', { id, revision: 2 }))
          expect(JSON.stringify(seen)).not.toMatch(/risk|ScoreTooLow|secret/i)
        }),
      ), slow)

    it.live('names the public field that clashes', () =>
      run(() =>
        Effect.gen(function* () {
          const { call } = yield* connect('ana')
          const { data: made } = yield* call('CreateContact', sam)
          yield* call('FlagContact', { id: made.id, revision: 1 })
          expect((yield* call('CreateContact', sam)).data).toMatchObject({
            code: 'NotUnique',
            detail: 'email',
          })
        }),
      ), slow)
  })
}

it.live('lists only what is exposed, with what each tool does and how it can refuse', () =>
  Effect.gen(function* () {
    const { app } = makeApp()
    const Few = mcp('Crm', [expose(Contact, ['find', 'create', 'flag'])])
    yield* Effect.gen(function* () {
      const client = yield* McpTest.makeClient(Few.layer({ headers: { token: 'ana' } }), {
        protocols: [McpProtocol.v2025_11_25],
      })
      const { tools } = yield* client.listTools()
      expect(tools.map(({ name }) => name)).toEqual(['FindContact', 'CreateContact', 'FlagContact'])
      expect(tools.map(({ annotations }) => annotations)).toMatchObject([
        { readOnlyHint: true, destructiveHint: false },
        { readOnlyHint: false, destructiveHint: false },
        { readOnlyHint: false, destructiveHint: true },
      ])
      expect(tools[2]?.description).toBe(`\
Runs \`flag\` on one Contact record. Sets archived to true, and changes data you cannot see. Returns the record: id, revision, createdAt, updatedAt, name, email, met, archived.

It can refuse with:
- AccessDenied: You may not run this operation.
- InvalidInput: The input does not fit this operation.
- NotFound: There is no such record, or you may not see it.
- Conflict: The record changed since you read it.
- NotUnique: Another record already has a value that must be unique.`)
      expect(tools[1]?.inputSchema).toEqual({
        type: 'object',
        properties: {
          name: { type: 'string', minLength: 2, maxLength: 100 },
          email: { type: 'string', description: 'An email address.' },
          met: { type: 'string', description: 'A moment in time, as ISO 8601 text with a zone, such as 2026-12-23T09:30:00Z.' },
        },
        required: ['name', 'email'],
        additionalProperties: false,
      })
      // Ana holds this grant, but the server does not offer it.
      const hidden = yield* Effect.flip(client.callTool({ name: 'DeleteContact', arguments: {} }))
      expect(hidden.message).toContain('not found')
    }).pipe(
      Effect.scoped,
      Effect.provide(app),
      Effect.provide(Layer.effectDiscard(Effect.orDie(createTables([Contact])))),
      Effect.provide(databases[0]![1]),
    )
  }))

it.effect('runs an operation from any package', () =>
  Effect.gen(function* () {
    const Ping: ExposedOperation = {
      name: 'Ping',
      description: 'Answers.',
      kind: 'read',
      input: { type: 'object' },
      failures: [],
      run: (input) => Effect.succeed({ heard: input }),
    }
    const client = yield* McpTest.makeClient(mcp('Any', [Ping]).layer({ headers: {} }), {
      protocols: [McpProtocol.v2026_07_28],
    })
    const { structuredContent } = yield* client.callTool({ name: 'Ping', arguments: { a: 1 } })
    expect(structuredContent).toEqual({ heard: { a: 1 } })

    expect(() => mcp('Any', [expose(Contact, ['find']), Ping])).not.toThrow()
    expect(() => mcp('Any', [Ping, Ping])).toThrow('Two tools are named Ping')
    expect(() => mcp('Any', [{ ...Ping, name: 'no spaces' }])).toThrow('cannot name a tool')
  }).pipe(Effect.scoped))
