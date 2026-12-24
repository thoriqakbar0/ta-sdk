import { DatabaseSync } from 'node:sqlite'
import { auth } from '@ta-sdk/auth'
import { RequestHeaders } from '@ta-sdk/core'
import { createTables, Database, type Id, models } from '@ta-sdk/db'
import { describe, expect, it } from '@effect/vitest'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import * as Stream from 'effect/Stream'
import { everything, list, Project, Unit } from '../../db/test/branches.fixture.test.ts'
import { databases, tagOf } from '../../db/test/databases.fixture.test.ts'
import { localD1 } from '../../db/test/local-d1.fixture.test.ts'

const slow = 60_000
const reads = everything.filter((name) => /^(Find|List)/.test(name))
const names = (records: ReadonlyArray<{ readonly name: string }>) => records.map(({ name }) => name).sort().join()
const titles = (records: ReadonlyArray<{ readonly title: string }>) => records.map(({ title }) => title).sort().join()

const authOn = (database: Parameters<typeof auth>[0]['database']) =>
  auth({
    database,
    secret: 'a-secret-only-for-tests-0123456789-abcdef',
    address: 'https://org.example',
    roles: { owner: everything, manager: everything, reader: reads },
  })

/** Ana owns a workspace with Europe > Berlin > Shop and Europe > London, and a project in each. Zoe owns another. */
const organisation = Effect.fnUntraced(function* (Auth: ReturnType<typeof authOn>) {
  yield* Effect.promise(Auth.createTables)
  yield* Effect.orDie(createTables(list))
  const enter = (operation: string, input: object) =>
    Effect.promise(async () => {
      const headers = { 'content-type': 'application/json', origin: 'https://org.example' }
      const request = new Request(`https://org.example/api/auth/${operation}`, { method: 'POST', headers, body: JSON.stringify(input) })
      const answer = await Auth.fetch(request)
      const cookie = answer.headers.getSetCookie().map((one) => one.split(';')[0]).join('; ')
      const { person, workspace } = (await answer.json()) as any
      return {
        personId: person.id as string,
        workspaceId: workspace.id as string,
        /** Makes every call inside come from the session of this person. */
        calls: Effect.provideService(RequestHeaders, { cookie }),
      }
    })
  const loginOf = (name: string) => ({ email: `${name}@example.com`, password: `${name} has a password` })
  const signUp = (name: string) => enter('SignUp', { name, ...loginOf(name) })
  const [ana, zoe, { personId }] = yield* Effect.all([signUp('ana'), signUp('zoe'), signUp('greta')])
  const place = { personId, workspaceId: ana.workspaceId }

  const unit = (name: string, parentId: Id<typeof Unit> | null) => Unit.create({ name, parentId })
  const units = yield* Effect.gen(function* () {
    const europe = yield* unit('Europe', null)
    const berlin = yield* unit('Berlin', europe.id)
    const shop = yield* unit('Shop', berlin.id)
    const london = yield* unit('London', europe.id)
    const project = (at: typeof berlin) => Project.create({ title: at.name, unitId: at.id })
    return {
      europe,
      berlin,
      shop,
      london,
      inBerlin: yield* project(berlin),
      inShop: yield* project(shop),
      inLondon: yield* project(london),
    }
  }).pipe(ana.calls)
  return {
    ...units,
    ana,
    /** The top unit of another workspace. */
    elsewhere: yield* unit('Elsewhere', null).pipe(zoe.calls),
    give: (role: 'manager' | 'reader', at?: { readonly id: string }) =>
      Effect.promise(() => Auth.addMember({ ...place, role, ...(at && { within: at.id }) })),
    takeBack: (at?: { readonly id: string }) =>
      Effect.promise(() => Auth.removeMember({ ...place, ...(at && { within: at.id }) })),
    /** Greta logs in, which opens the workspace of Ana once she is in it. */
    greta: Effect.map(enter('LogIn', loginOf('greta')), ({ calls }) => calls),
  }
})

type Organisation = Effect.Success<ReturnType<typeof organisation>>

for (const [name, records] of databases) {
  const people = name === 'SQLite' ? Effect.sync(() => new DatabaseSync(':memory:')) : localD1
  /** Runs a test with a database for the people and one for the records, both new. */
  const run = <A, E>(test: (org: Organisation) => Effect.Effect<A, E, any>) =>
    Effect.gen(function* () {
      const Auth = authOn(yield* people)
      const app = models('Org', list).pipe(Layer.provide(Auth.evidence), Layer.provideMerge(records))
      yield* Effect.flatMap(organisation(Auth), test).pipe(Effect.provide(app))
    }).pipe(Effect.scoped) as Effect.Effect<void, E>

  describe.concurrent(name, () => {
    it.live('gives one branch and nothing else, until the role is taken back', () =>
      run(({ berlin, shop, london, europe, inBerlin, inLondon, ana, give, takeBack, greta }) =>
        Effect.gen(function* () {
          yield* give('manager', berlin)
          const asGreta = yield* greta
          yield* Effect.gen(function* () {
            expect(names(yield* Unit.list())).toBe('Berlin,Shop')
            expect(titles(yield* Project.list())).toBe('Berlin,Shop')
            expect(yield* tagOf(Project.find(inLondon.id))).toBe('NotFound')
            for (const { id } of [london, europe]) expect(yield* Project.where({ unitId: { within: id } }).count()).toBe(0)
            expect(yield* tagOf(Project.update(inLondon, { title: 'Mine' }))).toBe('NotFound')
            expect(yield* tagOf(Project.create({ title: 'Out', unitId: london.id }))).toBe('MissingReference')
            expect(yield* tagOf(Unit.delete(berlin))).toBe('AccessDenied')

            // Somebody moves the shop, and it is no longer hers.
            yield* Unit.update(shop, { parentId: london.id }).pipe(ana.calls)
            expect(titles(yield* Project.list())).toBe('Berlin')

            const changed = yield* Project.update(inBerlin, { title: 'New' })
            yield* give('reader', berlin)
            expect(titles(yield* Project.list())).toBe('New')
            expect(yield* tagOf(Project.update(changed, { title: 'Newer' }))).toBe('AccessDenied')
            yield* takeBack(berlin)
            expect(yield* tagOf(Project.list())).toBe('AccessDenied')
            yield* give('manager', berlin)
            expect(titles(yield* Project.list())).toBe('New')
            yield* takeBack()
            expect(yield* tagOf(Project.list())).toBe('AccessDenied')
          }).pipe(asGreta)
        }),
      ), slow)

    it.live('stops cursors and streams that are open when a role is taken back', () =>
      run(({ berlin, london, give, takeBack, greta }) =>
        Effect.gen(function* () {
          yield* give('manager', berlin)
          yield* give('reader', london)
          const asGreta = yield* greta
          yield* Effect.gen(function* () {
            const page = Project.orderBy({ title: 'asc' })
            const { items, nextCursor } = yield* page.paginate({ limit: 1 })
            expect(titles(items)).toBe('Berlin')
            const next = page.paginate({ limit: 1, after: nextCursor! })
            expect(titles((yield* next).items)).toBe('London')
            yield* takeBack(london)
            expect(yield* tagOf(next)).toBe('InvalidInput')
            yield* takeBack(berlin)
            expect(yield* tagOf(next)).toBe('AccessDenied')

            yield* give('manager', berlin)
            // One read of a stream takes 250 records.
            const { execute } = yield* Database
            yield* execute(`with recursive n(i) as (select 1 union all select i + 1 from n where i < 300)
              insert into project (id, scope, revision, createdAt, updatedAt, title, cost, unitId)
              select 'project_' || i, scope, 1, 0, 0, 'p', 1, id from n, (select id, scope from unit where id = '${berlin.id}')`)
            let seen = 0
            const open = Project.stream().pipe(
              Stream.tap(() => (++seen === 1 ? takeBack(berlin) : Effect.void)),
              Stream.runDrain,
            )
            expect(yield* tagOf(open)).toBe('AccessDenied')
            // What the first read held, and nothing of the next.
            expect(seen).toBe(250)
          }).pipe(asGreta)
        }),
      ), slow)

    it.live('never adds up to more than each role gives', () =>
      run(({ berlin, shop, london, elsewhere, inBerlin, inLondon, give, greta }) =>
        Effect.gen(function* () {
          // A record of another workspace, and no record at all, are both nothing here.
          yield* give('manager', elsewhere)
          yield* give('manager', { id: 'unit_none' })
          const asGreta = yield* greta
          yield* Effect.gen(function* () {
            expect([yield* Unit.list(), yield* Project.list()]).toEqual([[], []])
            expect(yield* tagOf(Unit.find(elsewhere.id))).toBe('NotFound')
            for (const unitId of [elsewhere.id, 'unit_none' as typeof elsewhere.id]) {
              expect(yield* tagOf(Project.create({ title: 'Out', unitId }))).toBe('MissingReference')
            }

            yield* give('manager', shop)
            yield* give('reader', london)
            expect(names(yield* Unit.list())).toBe('London,Shop')
            expect(yield* tagOf(Project.delete(inLondon))).toBe('NotFound')
            expect(yield* tagOf(Unit.update(shop, { parentId: london.id }))).toBe('AccessDenied')

            // Reads everything, and still changes only the branch.
            yield* give('reader')
            expect(yield* Project.count()).toBe(3)
            expect(yield* tagOf(Project.delete(inBerlin))).toBe('NotFound')
            yield* give('manager', berlin)
            yield* Project.delete(inBerlin)
            expect(yield* tagOf(Project.delete(inLondon))).toBe('NotFound')
          }).pipe(asGreta)
        }),
      ), slow)
  })
}
