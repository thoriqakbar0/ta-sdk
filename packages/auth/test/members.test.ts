import { DatabaseSync } from 'node:sqlite'
import { expect, it, vi } from 'vitest'
import { checkMembers, open } from './members-cases.ts'

checkMembers('SQLite', async () => new DatabaseSync(':memory:'))

it('leaves no role in a branch behind without foreign keys', async () => {
  const app = await open(new DatabaseSync(':memory:', { enableForeignKeyConstraints: false }))
  expect((await app.as('ana', 'RemoveMember', { personId: app.id('greta') })).status).toBe(200)
  expect(await app.adapter.findMany({ model: 'branchRole' })).toEqual([])
})

it('removes somebody wholly or not at all, also without foreign keys', async () => {
  const database = new DatabaseSync(':memory:', { enableForeignKeyConstraints: false })
  const app = await open(database)
  const before = await app.held()
  database.exec(`create trigger "fails" before delete on "branchRole" begin select raise(abort, 'full'); end`)
  vi.spyOn(console, 'error').mockImplementation(() => {})
  const failed = await app.as('ana', 'RemoveMember', { personId: app.id('greta') })
  vi.restoreAllMocks()
  database.exec('drop trigger "fails"')
  expect([failed.status, await app.held()]).toEqual([500, before])
  expect((await app.as('ana', 'RemoveMember', { personId: app.id('greta') })).status).toBe(200)
})

it('waits for a transaction of Better Auth, so that one cannot undo a role', async () => {
  const app = await open(new DatabaseSync(':memory:'))
  const { adapter } = app
  // One that starts right after Ana was let in, stays open for a moment, and is undone.
  let signUp: Promise<unknown> | undefined
  const { findOne } = adapter
  vi.spyOn(adapter, 'findOne').mockImplementation(async (wanted: any) => {
    const found = await findOne(wanted)
    if (wanted.model !== 'organization' || signUp) return found as never
    await new Promise<void>((isOpen) => {
      signUp = adapter
        .transaction(async () => {
          isOpen()
          await new Promise((resolve) => setTimeout(resolve, 100))
          throw new Error('undone')
        })
        .catch((error: Error) => error.message)
    })
    return found as never
  })
  const given = await app.as('ana', 'AddMember', { personId: app.id('cleo'), role: 'owner' })
  vi.restoreAllMocks()
  expect([given.status, await signUp]).toEqual([200, 'undone'])
  expect(await app.held()).toMatchObject({ cleo: 'owner' })
})
