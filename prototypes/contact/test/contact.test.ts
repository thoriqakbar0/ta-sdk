import * as Domain from '@alchemy.run/domain'
import * as D1Client from '@effect/sql-d1/D1Client'
import * as SqliteClient from '@effect/sql-sqlite-node/SqliteClient'
import { describe, expect, it } from '@effect/vitest'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import * as SqlClient from 'effect/sql/SqlClient'
import { Miniflare } from 'miniflare'
import { AccessLive, Evidence } from '../src/access.ts'
import { ContactRowsLive, Crm, CrmApi, ListContactsLive } from '../src/contact.ts'
import { ContactStore, createTable, D1Store, SqliteStore } from '../src/store.ts'

const migrate = Layer.effectDiscard(
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient
    for (const statement of createTable) yield* sql.unsafe(statement)
  }),
)

const Sqlite = SqliteStore.pipe(
  Layer.provide(migrate),
  Layer.provide(SqliteClient.layer({ filename: ':memory:' })),
)

const LocalD1 = Layer.unwrap(
  Effect.gen(function* () {
    const flare = yield* Effect.acquireRelease(
      Effect.sync(
        () =>
          new Miniflare({
            workers: [
              {
                config: {
                  name: 'local-d1',
                  compatibilityDate: '2026-12-01',
                  env: { DB: { type: 'd1' } },
                  manifest: {
                    mainModule: 'index.mjs',
                    modulesRoot: '/',
                    modules: {
                      'index.mjs': {
                        type: 'esm',
                        contents: 'export default { fetch: () => new Response() }',
                      },
                    },
                  },
                },
              },
            ],
          }),
      ),
      (instance) => Effect.promise(() => instance.dispose()),
    )
    const db = yield* Effect.promise(() => flare.getD1Database('DB'))
    return D1Store.pipe(Layer.provide(migrate), Layer.provide(D1Client.layer({ db: db as never })))
  }),
)

type Granted = Record<string, { workspaceId: string; grants: Set<string> }>

const all = () => new Set(['CreateContact', 'ListContacts'])

const setup = () => {
  const people: Granted = {
    ana: { workspaceId: 'w1', grants: all() },
    ben: { workspaceId: 'w2', grants: all() },
    eve: { workspaceId: 'w1', grants: new Set() },
    lee: { workspaceId: 'w1', grants: new Set(['ListContacts']) },
  }
  const calls = { insert: 0, list: 0 }
  const evidence = Layer.succeed(Evidence, {
    resolve: (headers) =>
      Effect.sync(() => {
        const id = headers['x-actor']
        const found = id === undefined ? undefined : people[id]
        return id && found
          ? { actor: { id, workspaceId: found.workspaceId }, grants: found.grants }
          : undefined
      }),
  })
  const counted = Layer.effect(
    ContactStore,
    Effect.map(ContactStore, (store) => ({
      insert: (rows) => Effect.suspend(() => (calls.insert++, store.insert(rows))),
      list: (id) => Effect.suspend(() => (calls.list++, store.list(id))),
    })),
  )
  const world = <E>(store: Layer.Layer<ContactStore, E>) =>
    AccessLive.pipe(
      Layer.provide(evidence),
      Layer.provideMerge(Crm.layer(Layer.mergeAll(ContactRowsLive, ListContactsLive))),
      Layer.provideMerge(counted.pipe(Layer.provide(store))),
      Layer.provide(Domain.InMemory),
    )
  return { people, calls, world }
}

const as = (id: string) => ({ headers: { 'x-actor': id } })
const contact = (contactId: string, email = `${contactId}@example.com`) => ({
  contactId,
  name: contactId,
  email,
})

for (const [name, store] of [
  ['SQLite', Sqlite],
  ['local D1', LocalD1],
] as const) {
  describe(name, () => {
    it.live('creates a contact and lists it inside its workspace', () => {
      const { world } = setup()
      return Effect.gen(function* () {
        const crm = yield* CrmApi.clientInProcess
        const receipt = yield* crm.CreateContact(contact('c1'), as('ana'))
        const mine = yield* crm.ListContacts({}, { ...as('ana'), atLeast: receipt })
        expect(mine).toEqual([
          { id: 'c1', workspaceId: 'w1', name: 'c1', email: 'c1@example.com' },
        ])
        expect(yield* crm.ListContacts({}, as('ben'))).toEqual([])
      }).pipe(Effect.scoped, Effect.provide(world(store)))
    })

    it.live('refuses callers without access before any handler runs', () => {
      const { world, calls, people } = setup()
      return Effect.gen(function* () {
        const crm = yield* CrmApi.clientInProcess
        for (const caller of [as('eve'), as('nobody'), {}]) {
          const create = yield* crm.CreateContact(contact('c1'), caller).pipe(Effect.flip)
          const list = yield* crm.ListContacts({}, caller).pipe(Effect.flip)
          expect([create._tag, list._tag]).toEqual(['AccessDenied', 'AccessDenied'])
        }
        expect(calls).toEqual({ insert: 0, list: 0 })
        // The refused creates left nothing behind: the same id is still free.
        const receipt = yield* crm.CreateContact(contact('c1'), as('ana'))
        expect(yield* crm.ListContacts({}, { ...as('ana'), atLeast: receipt })).toHaveLength(1)
        // Access is read on every call, so a revoked grant stops the next one.
        people['ana']?.grants.clear()
        const revoked = yield* crm.CreateContact(contact('c2'), as('ana')).pipe(Effect.flip)
        expect(revoked._tag).toBe('AccessDenied')
        // The revoked call created nothing: once access returns, the id is free.
        people['ana']?.grants.add('CreateContact')
        expect((yield* crm.CreateContact(contact('c2'), as('ana'))).version).toBe(1)
      }).pipe(Effect.scoped, Effect.provide(world(store)))
    })

    it.live('a grant opens only the operation it names', () => {
      const { world } = setup()
      return Effect.gen(function* () {
        const crm = yield* CrmApi.clientInProcess
        expect(yield* crm.ListContacts({}, as('lee'))).toEqual([])
        const create = yield* crm.CreateContact(contact('c1'), as('lee')).pipe(Effect.flip)
        expect(create._tag).toBe('AccessDenied')
      }).pipe(Effect.scoped, Effect.provide(world(store)))
    })

    // The next two record gaps in the plain Domain mapping. They are not the
    // behavior SPEC.md asks for. See README.md.
    it.live('gap: a duplicate email is accepted, but its row is never stored', () => {
      const { world } = setup()
      return Effect.gen(function* () {
        const crm = yield* CrmApi.clientInProcess
        const first = yield* crm.CreateContact(contact('c1', 'same@example.com'), as('ana'))
        yield* crm.ListContacts({}, { ...as('ana'), atLeast: first })
        const second = yield* crm.CreateContact(contact('c2', 'same@example.com'), as('ana'))
        expect(second.version).toBe(1)
        yield* Effect.sleep('200 millis')
        expect((yield* crm.ListContacts({}, as('ana'))).map(({ id }) => id)).toEqual(['c1'])
        // Waiting for the lost row never finishes.
        const waited = yield* crm
          .ListContacts({}, { ...as('ana'), atLeast: second })
          .pipe(Effect.timeoutOption('1 second'))
        expect(waited._tag).toBe('None')
      }).pipe(Effect.scoped, Effect.provide(world(store)))
    })

    it.live('gap: after a restart in memory, an existing id is accepted again', () =>
      Effect.gen(function* () {
        const { world } = setup()
        const kept = Layer.succeedContext(yield* Layer.build(store))
        const create = Effect.gen(function* () {
          const crm = yield* CrmApi.clientInProcess
          const receipt = yield* crm.CreateContact(contact('c1'), as('ana'))
          return yield* crm.ListContacts({}, { ...as('ana'), atLeast: receipt })
        }).pipe(Effect.scoped, Effect.provide(world(kept), { local: true }))
        expect(yield* create).toHaveLength(1)
        // Rows survived. The events that decide `ContactExists` did not.
        expect(yield* create).toHaveLength(1)
      }).pipe(Effect.scoped),
    )
  })
}
