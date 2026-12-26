import { DatabaseSync } from 'node:sqlite'
import { describe, expect, it } from '@effect/vitest'
import { RequestHeaders } from '@ta-sdk/core'
import { createTables, Database, type Id, models, type Operations } from '@ta-sdk/db'
import { client } from '@ta-sdk/rpc/client'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import * as McpProtocol from 'effect/ai/McpProtocol'
import * as McpTest from 'effect/ai/McpTest'
import { hostTables } from '../../db/src/host.ts'
import { databases, tagOf } from '../../db/test/databases.fixture.test.ts'
import { localD1 } from '../../db/test/local-d1.fixture.test.ts'
import { api } from '@ta-sdk/rpc/http'
import { sessions } from './access.ts'
import * as News from './article.ts'
import { Api, Tools, Workshop } from './workshop.ts'

const base = 'https://classes.example/api'
const slow = 60_000

it('starts without an account or any business routes', async () => {
  const blank = api('Blank', [], { path: '/api' })
  const { fetch, dispose } = blank.serve(Layer.empty)
  try {
    expect(blank.outline).toEqual([])
    for (const name of ['ListWorkshop', 'PublishArticle']) {
      const reply = await fetch(new Request(`${base}/${name}`, { method: 'POST' }))
      expect(reply.status).toBe(404)
      expect(await reply.json()).toMatchObject({ code: 'UnknownOperation' })
    }
  } finally {
    await dispose()
  }
})

const stored = Effect.gen(function* () {
  const { drizzle } = yield* Database
  return {
    rows: yield* drizzle.select().from(Workshop.definition.table),
    history: yield* Effect.forEach(hostTables, (table) => drizzle.select().from(table)),
  }
})

const connect = Effect.fnUntraced(function* (cookie?: string) {
  const headers: Record<string, string> = cookie === undefined ? {} : { cookie }
  const run = Effect.runPromiseWith(yield* Effect.context<Operations>())
  const http = client<typeof Api>(base, { headers, fetch: (request) => run(Api.handle(request)) })
  const agent = yield* McpTest.makeClient(Tools.layer({ headers }), {
    protocols: [McpProtocol.v2025_11_25],
  })
  const tool = (name: string, input: Record<string, unknown> = {}) =>
    agent.callTool({ name, arguments: input })
  return { http, agent, tool, calls: Effect.provideService(RequestHeaders, headers) }
})

type Sessions = Awaited<ReturnType<typeof sessions>>
type Caller = Effect.Success<ReturnType<typeof connect>>
type Role = 'guest' | 'member' | 'admin'

const sortedIds = (rows: ReadonlyArray<{ id: string }>) => rows.map(({ id }) => id).sort()

const browse = Effect.fnUntraced(function* (auth: Sessions, { http, agent, tool, calls }: Caller) {
  const create = (title: string, cookie = auth.admin) =>
    Workshop.create({ title }).pipe(Effect.provideService(RequestHeaders, { cookie }))
  const other = yield* create('Private', auth.other)
  const serverRow = yield* create('Server')
  const httpRow = yield* create('HTTP')
  const mcpRow = yield* create('MCP')
  const ids = sortedIds([serverRow, httpRow, mcpRow])

  expect(sortedIds(yield* Workshop.list().pipe(calls))).toEqual(ids)
  expect(yield* tagOf(Workshop.find(other.id).pipe(calls))).toBe('NotFound')
  const workshop = yield* Workshop.find(serverRow.id).pipe(calls)
  const ref = { id: workshop.id, revision: workshop.revision }

  const web = yield* Effect.promise(async () => {
    expect(sortedIds((await http.ListWorkshop()).items)).toEqual(ids)
    await expect(http.FindWorkshop({ id: other.id })).rejects.toMatchObject({ code: 'NotFound' })
    const { id, revision } = await http.FindWorkshop({ id: httpRow.id })
    return { id, revision }
  })

  const tools = (yield* agent.listTools()).tools.map(({ name }) => name).sort()
  expect(tools).toEqual(['BookWorkshop', 'FindWorkshop', 'ListWorkshop'])
  const listed = (yield* tool('ListWorkshop')).structuredContent
  const expected = ids.map((id) => expect.objectContaining({ id }))
  expect(listed).toMatchObject({ items: expect.arrayContaining(expected) })
  expect(listed).toHaveProperty('items.length', ids.length)
  const hidden = yield* tool('FindWorkshop', { id: other.id })
  expect(hidden.structuredContent).toMatchObject({ code: 'NotFound' })
  const mcp = { id: mcpRow.id, revision: mcpRow.revision }
  expect((yield* tool('FindWorkshop', { id: mcp.id })).structuredContent).toMatchObject(mcp)
  return { workshop, ref, web, mcp, other }
})

type Rows = Effect.Success<ReturnType<typeof browse>>
const changes = { title: 'Changed' }

const deniedWrites = Effect.fnUntraced(function* (
  role: Role,
  { http, tool, calls }: Caller,
  { workshop, ref, web, mcp, other }: Rows,
) {
  for (const [name, input] of Object.entries({
    CreateWorkshop: changes, UpdateWorkshop: { ...ref, changes }, DeleteWorkshop: ref,
  })) {
    expect((yield* Effect.flip(tool(name, input))).message).toContain('not found')
  }
  if (role !== 'admin') {
    expect(yield* tagOf(Workshop.create(changes).pipe(calls))).toBe('AccessDenied')
    expect(yield* tagOf(Workshop.update(ref, changes).pipe(calls))).toBe('AccessDenied')
    expect(yield* tagOf(Workshop.delete(ref).pipe(calls))).toBe('AccessDenied')
    yield* Effect.promise(async () => {
      await expect(http.CreateWorkshop(changes)).rejects.toMatchObject({ status: 403 })
      await expect(http.UpdateWorkshop({ ...web, changes })).rejects.toMatchObject({ status: 403 })
      await expect(http.DeleteWorkshop(web)).rejects.toMatchObject({ status: 403 })
    })
  } else {
    yield* Effect.promise(async () => {
      // @ts-expect-error Even an owner cannot set the seat count.
      const edit = http.UpdateWorkshop({ ...web, changes: { seatsLeft: 10 } })
      await expect(edit).rejects.toMatchObject({ code: 'InvalidInput' })
      // @ts-expect-error Creation uses the model default.
      const create = http.CreateWorkshop({ title: 'Extra', seatsLeft: 10 })
      await expect(create).rejects.toMatchObject({ code: 'InvalidInput' })
    })
  }

  const hidden = { id: other.id, revision: other.revision }
  const denied = role === 'guest' ? 'AccessDenied' : 'NotFound'
  expect(yield* tagOf(other.book().pipe(calls))).toBe(denied)
  yield* Effect.promise(async () => {
    await expect(http.BookWorkshop(hidden)).rejects.toMatchObject({ code: denied })
  })
  expect((yield* tool('BookWorkshop', hidden)).structuredContent).toMatchObject({ code: denied })
  if (role === 'guest') {
    expect(yield* tagOf(workshop.book().pipe(calls))).toBe('AccessDenied')
    yield* Effect.promise(async () => {
      await expect(http.BookWorkshop(web)).rejects.toMatchObject({ code: 'AccessDenied' })
    })
    expect((yield* tool('BookWorkshop', mcp)).structuredContent).toMatchObject({ code: 'AccessDenied' })
  }
})

const lastSeat = Effect.fnUntraced(function* (
  { http, tool, calls }: Caller,
  { workshop, ref, web, mcp }: Rows,
) {
  const booked = { seatsLeft: 0, revision: 2 }
  expect(yield* workshop.book().pipe(calls)).toMatchObject({ id: ref.id, ...booked })
  expect(yield* Effect.promise(() => http.BookWorkshop(web))).toMatchObject({ id: web.id, ...booked })
  expect((yield* tool('BookWorkshop', mcp)).structuredContent).toMatchObject({ id: mcp.id, ...booked })
  const after = yield* stored
  expect(yield* tagOf(workshop.book().pipe(calls))).toBe('Conflict')
  const fresh = yield* Workshop.find(ref.id).pipe(calls)
  expect(yield* tagOf(fresh.book().pipe(calls))).toBe('Full')
  yield* Effect.promise(async () => {
    await expect(http.BookWorkshop(web)).rejects.toMatchObject({ code: 'Conflict', status: 409 })
    const { id, revision } = await http.FindWorkshop({ id: web.id })
    await expect(http.BookWorkshop({ id, revision })).rejects.toMatchObject({
      code: 'Full', status: 422, message: 'No seats left.', next: 'Choose another workshop.',
    })
  })
  expect((yield* tool('BookWorkshop', mcp)).structuredContent).toMatchObject({ code: 'Conflict' })
  expect((yield* tool('BookWorkshop', { ...mcp, revision: 2 })).structuredContent).toMatchObject({
    code: 'Full', next: 'Choose another workshop.',
  })
  expect(yield* stored).toEqual(after)
})

const manage = Effect.fnUntraced(function* ({ http, calls }: Caller) {
  const made = yield* Workshop.create({ title: 'New' }).pipe(calls)
  const edited = yield* Workshop.update(made, changes).pipe(calls)
  expect(edited.title).toBe(changes.title)
  yield* Workshop.delete(edited).pipe(calls)
  expect(yield* tagOf(Workshop.find(made.id).pipe(calls))).toBe('NotFound')
  yield* Effect.promise(async () => {
    const { id, revision } = await http.CreateWorkshop({ title: 'New' })
    const updated = await http.UpdateWorkshop({ id, revision, changes })
    expect(updated.title).toBe(changes.title)
    await http.DeleteWorkshop({ id, revision: updated.revision })
    await expect(http.FindWorkshop({ id })).rejects.toMatchObject({ code: 'NotFound' })
  })
})

const permissions = Effect.fnUntraced(function* (auth: Sessions, role: Role) {
  let cookie: string | undefined
  if (role === 'member') cookie = yield* Effect.promise(auth.join)
  if (role === 'admin') cookie = auth.admin
  const caller = yield* connect(cookie)
  const rows = yield* browse(auth, caller)
  const before = yield* stored
  yield* deniedWrites(role, caller, rows)
  expect(yield* stored).toEqual(before)
  if (role !== 'guest') yield* lastSeat(caller, rows)
  if (role === 'admin') yield* manage(caller)
})

const loseAccess = Effect.fnUntraced(function* (auth: Sessions, reason: 'revocation' | 'logout') {
  const { id } = yield* Workshop.create({ title: 'Available' }).pipe(
    Effect.provideService(RequestHeaders, { cookie: auth.admin }),
  )
  const cookie = yield* Effect.promise(auth.join)
  const { http, tool, calls } = yield* connect(cookie)
  const workshop = yield* Workshop.find(id).pipe(calls)
  const { revision } = yield* Effect.promise(() => http.FindWorkshop({ id }))
  const ref = { id, revision }
  expect((yield* tool('FindWorkshop', { id })).structuredContent).toMatchObject(ref)
  const before = yield* stored
  if (reason === 'revocation') yield* Effect.promise(auth.revoke)
  else yield* Effect.promise(() => auth.logout(cookie))

  expect(yield* tagOf(workshop.book().pipe(calls))).toBe('AccessDenied')
  yield* Effect.promise(async () => {
    await expect(http.BookWorkshop(ref)).rejects.toMatchObject({ code: 'AccessDenied' })
    await expect(http.FindWorkshop({ id })).rejects.toMatchObject({ code: 'AccessDenied' })
  })
  for (const [name, input] of [['BookWorkshop', ref], ['FindWorkshop', { id }]] as const) {
    const denied = yield* tool(name, input)
    expect(denied).toMatchObject({ isError: true, structuredContent: { code: 'AccessDenied' } })
  }
  expect(yield* stored).toEqual(before)
})

for (const [name, records] of databases) {
  const people = name === 'SQLite'
    ? Effect.acquireRelease(
        Effect.sync(() => new DatabaseSync(':memory:')),
        (db) => Effect.sync(() => db.close()),
      )
    : localD1

  const run = <E, R>(test: (auth: Sessions) => Effect.Effect<void, E, R>) =>
    Effect.gen(function* () {
      const database = yield* people
      const auth = yield* Effect.promise(() => sessions(database))
      const app = models('Classes', [Workshop]).pipe(
        Layer.provide(auth.evidence),
        Layer.provideMerge(Layer.effectDiscard(createTables([Workshop]))),
        Layer.provideMerge(records),
      )
      yield* test(auth).pipe(Effect.provide(app))
    }).pipe(Effect.scoped)

  describe(name, () => {
    for (const role of ['guest', 'member', 'admin'] as const) {
      it.live(`checks ${role} access on the server, HTTP and MCP`, () =>
        run((auth) => permissions(auth, role)), slow)
    }
    for (const reason of ['revocation', 'logout'] as const) {
      it.live(`refuses the same session after ${reason}`, () =>
        run((auth) => loseAccess(auth, reason)), slow)
    }

    it('publishes an article independently and requires a headline and an article ID', async () => {
      const { fetch, dispose } = News.Api.serve(News.App.pipe(Layer.provide(records)))
      try {
        const news = client<typeof News.Api>(base, { fetch })
        // @ts-expect-error A headline is required.
        await expect(news.CreateArticle({})).rejects.toMatchObject({ code: 'InvalidInput' })
        const draft = await news.CreateArticle({ headline: 'Open studio' })
        expect(draft.published).toBe(false)
        const id: Id<typeof Workshop> = 'workshop_other'
        // @ts-expect-error An ID belongs to one model.
        const wrongModel = news.PublishArticle({ id, revision: draft.revision })
        await expect(wrongModel).rejects.toMatchObject({ code: 'NotFound', status: 404 })
        const published = await news.PublishArticle({ id: draft.id, revision: draft.revision })
        expect(published).toMatchObject({ headline: draft.headline, published: true, revision: 2 })
      } finally {
        await dispose()
      }
    }, slow)
  })
}
