import { DatabaseSync } from 'node:sqlite'
import { betterAuth } from 'better-auth'
import { getMigrations } from 'better-auth/db/migration'
import { organization } from 'better-auth/plugins'
import * as Effect from 'effect/Effect'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { localD1 } from '../../db/test/local-d1.fixture.test.ts'
import { start } from './start.ts'

const berlin = 'unit_berlin'
const london = 'unit_london'
const owner = ['ListDeal', 'WinDeal']

type Database = Parameters<typeof start>[0]
const databases: ReadonlyArray<readonly [string, () => Promise<Database>]> = [
  ['SQLite', async () => new DatabaseSync(':memory:')],
  ['local D1', () => Effect.runPromise(localD1)],
]

let signedUp = 0
/** Somebody who has not signed up yet. */
const somebody = (name: string) => ({ name, email: `p${++signedUp}@example.com`, password: 'a long password' })
const loginOf = ({ email, password }: { email: string; password: string }) => ({ email, password })

/** Ana with a new workspace, and Greta, who signed up and is not in it yet. */
const twoPeople = async (app: Awaited<ReturnType<typeof start>>) => {
  const [ana, greta] = [somebody('Ana'), somebody('Greta')]
  const { workspace, person } = (await app.browser().call('SignUp', ana)).body
  const page = app.browser()
  const own = (await page.call('SignUp', greta)).body
  const place = { personId: own.person.id as string, workspaceId: workspace.id as string }
  const { adapter } = await app.Auth.native.$context
  const membersOf = (workspaceId: string) =>
    adapter.findMany<{ id: string }>({ model: 'member', where: [{ field: 'organizationId', value: workspaceId }] })
  return {
    ...app,
    ana: { personId: person.id as string, workspaceId: workspace.id as string },
    /** Greta in the workspace of Ana. */
    place,
    ownWorkspace: own.workspace,
    logIn: async () => (await page.call('LogIn', loginOf(greta))).body,
    logInAsAna: async () => (await app.browser().call('LogIn', loginOf(ana))).body,
    whoAmI: () => page.call('WhoAmI'),
    /** What the rest of the app gets to know about her. */
    proves: () => app.evidence(page.cookie()),
    members: () => membersOf(place.workspaceId),
    /** The roles in a branch of the workspace of Ana, also those of nobody. */
    branchRoles: async () => {
      const all = await adapter.findMany<{ memberId: string }>({ model: 'branchRole', limit: 10_000 })
      return all.filter(({ memberId }) => memberId.startsWith(place.workspaceId))
    },
  }
}

for (const [name, open] of databases) {
  // Each has its own people and workspaces, so they need not wait for one another.
  describe.concurrent(name, () => {
    let app: Awaited<ReturnType<typeof start>>
    beforeAll(async () => void (app = await start(await open())), 60_000)

    it('gives, changes and takes back a role in one branch, from the next call on', async () => {
      const { Auth, place, logIn, whoAmI, proves } = await twoPeople(app)
      await Auth.addMember({ ...place, role: 'owner', within: berlin })
      const me = await logIn()
      expect(me).toMatchObject({
        workspace: { id: place.workspaceId },
        grants: [],
        branches: [{ role: 'owner', within: berlin, grants: owner }],
      })
      expect(me).not.toHaveProperty('role')
      const actor = { id: place.personId, scope: place.workspaceId }
      expect(await proves()).toEqual({ actor, grants: new Set(), branches: [{ within: berlin, grants: new Set(owner) }] })

      // Again in the same branch changes that role. In another branch it is one more.
      await Auth.addMember({ ...place, role: 'member', within: berlin })
      await Auth.addMember({ ...place, role: 'owner', within: 'unit_amsterdam' })
      expect((await whoAmI()).body.branches).toEqual([
        { role: 'owner', within: 'unit_amsterdam', grants: owner },
        { role: 'member', within: berlin, grants: ['ListDeal'] },
      ])

      await Auth.removeMember({ ...place, within: 'unit_amsterdam' })
      expect((await proves())?.branches).toEqual([{ within: berlin, grants: new Set(['ListDeal']) }])
      // Nobody has it there any more, and saying so again is fine.
      await Auth.removeMember({ ...place, within: 'unit_amsterdam' })
      await Auth.removeMember({ ...place, within: berlin })
      // She stays in the workspace, and may do nothing there.
      expect(await proves()).toEqual({ actor, grants: new Set(), branches: [] })
      expect((await whoAmI()).body).toMatchObject({ workspace: { id: place.workspaceId }, grants: [], branches: [] })
    })

    it('keeps the role for the whole workspace apart from those in a branch', async () => {
      const { Auth, place, logIn, whoAmI } = await twoPeople(app)
      await Auth.addMember({ ...place, role: 'member' })
      await Auth.addMember({ ...place, role: 'owner', within: berlin })
      const both = { role: 'member', grants: ['ListDeal'], branches: [{ role: 'owner', within: berlin, grants: owner }] }
      expect(await logIn()).toMatchObject(both)
      await Auth.addMember({ ...place, role: 'owner' })
      expect((await whoAmI()).body).toMatchObject({ ...both, role: 'owner', grants: owner })
      await Auth.removeMember({ ...place, within: berlin })
      expect((await whoAmI()).body).toMatchObject({ role: 'owner', branches: [] })
    })

    it('ends every branch with the membership, and none comes back with a new one', async () => {
      const { Auth, ana, place, logIn, whoAmI, proves, branchRoles, ownWorkspace } = await twoPeople(app)
      await Auth.addMember({ ...place, role: 'owner', within: berlin })
      await Auth.addMember({ ...place, role: 'owner', within: london })
      await Auth.addMember({ ...ana, role: 'member', within: london })
      await logIn()
      await Auth.removeMember(place)
      expect([(await whoAmI()).status, await proves()]).toEqual([401, undefined])
      // Ana's own stays.
      expect(await branchRoles()).toHaveLength(1)
      await Auth.removeMember(place)
      expect((await logIn()).workspace).toEqual(ownWorkspace)

      await Auth.addMember({ ...place, role: 'member' })
      expect(await logIn()).toMatchObject({ workspace: { id: place.workspaceId }, role: 'member', branches: [] })
    })

    it('keeps one role for each branch when calls race', async () => {
      const { Auth, place, logIn, whoAmI, members, branchRoles } = await twoPeople(app)
      const give = (role: 'owner' | 'member', within?: string) =>
        Auth.addMember({ ...place, role, ...(within === undefined ? {} : { within }) })
      await Promise.all([give('owner', berlin), give('member', berlin), give('owner', london), give('member')])
      const me = await logIn()
      // Whichever came last, the role for the whole workspace is never lost, and never `owner`.
      expect(me).toMatchObject({ workspace: { id: place.workspaceId }, role: 'member', grants: ['ListDeal'] })
      expect(me.branches.map(({ within }: any) => within)).toEqual([berlin, london])
      expect(await branchRoles()).toHaveLength(2)

      // Taken out while somebody gives a role: she has a whole membership after it or none.
      await Promise.allSettled([Auth.removeMember(place), give('owner', berlin), give('owner', 'unit_paris')])
      const ids = (await members()).map(({ id }) => id)
      for (const { memberId } of await branchRoles()) expect(ids).toContain(memberId)
      expect([200, 401]).toContain((await whoAmI()).status)
    })

    it('never turns a missing branch into the whole workspace', async () => {
      const { Auth, ana, place, members, logInAsAna } = await twoPeople(app)
      const before = await members()
      const nowhere: { id: string } | undefined = undefined
      for (const within of [(nowhere as { id: string } | undefined)?.id, '', null as never]) {
        await expect(Auth.addMember({ ...place, role: 'owner', within })).rejects.toThrow(/`within`/)
        await expect(Auth.removeMember({ ...ana, within })).rejects.toThrow(/`within`/)
      }
      expect(await members()).toEqual(before)
      expect((await logInAsAna()).role).toBe('owner')
    })

    it('gives nothing for a role that is not in the app', async () => {
      const { Auth, place, logIn, proves } = await twoPeople(app)
      await Auth.addMember({ ...place, role: 'toString' as never, within: berlin })
      expect((await logIn()).branches).toEqual([{ role: 'toString', within: berlin, grants: [] }])
      expect((await proves())?.branches).toEqual([{ within: berlin, grants: new Set() }])
      // @ts-expect-error No such role.
      const misspelled: Parameters<typeof Auth.addMember>[0] = { ...place, role: 'membr', within: berlin }
      expect(misspelled.role).toBe('membr')
    })

    it('reads every branch, however many somebody has', async () => {
      const { Auth, place, logIn, proves, branchRoles } = await twoPeople(app)
      await Auth.addMember({ ...place, role: 'member', within: 'unit_000' })
      const [given] = await branchRoles()
      // Better Auth reads 100 rows unless it is told otherwise.
      const units = Array.from({ length: 101 }, (_, at) => `unit_${String(at).padStart(3, '0')}`)
      const { adapter } = await Auth.native.$context
      const add = (within: string) => adapter.create({ model: 'branchRole', data: { ...given, id: `${place.workspaceId} ${within}`, within }, forceAllowId: true })
      await Promise.all(units.slice(1).map(add))
      await logIn()
      expect((await proves())?.branches?.map(({ within }) => within)).toEqual(units)
    })

    it('gives a branch to somebody whom Better Auth itself made a member', async () => {
      const { Auth, place, logIn } = await twoPeople(app)
      const { adapter } = await Auth.native.$context
      const data = { userId: place.personId, organizationId: place.workspaceId, role: 'member', createdAt: new Date(Date.now() + 1000) }
      const { id } = await adapter.create<typeof data, { id: string }>({ model: 'member', data })
      await Auth.addMember({ ...place, role: 'owner', within: berlin })
      expect(await logIn()).toMatchObject({ role: 'member', branches: [{ role: 'owner', within: berlin }] })
      await Auth.removeMember(place)
      expect(await adapter.findMany({ model: 'branchRole', where: [{ field: 'memberId', value: id }] })).toEqual([])
    })

    it('adds its table to a database that is in use, and keeps the people in it', async () => {
      const greta = somebody('Greta')
      const database = await open()
      const before = betterAuth({
        database,
        secret: 'a-secret-only-for-tests-0123456789-abcdef',
        baseURL: 'https://crm.example',
        telemetry: { enabled: false },
        emailAndPassword: { enabled: true },
        plugins: [organization()],
      })
      await (await getMigrations(before.options)).runMigrations()
      const { user } = await before.api.signUpEmail({ body: greta })
      const { adapter } = await before.$context
      const made = { name: 'Aster Group', slug: 'aster', createdAt: new Date() }
      const { id } = await adapter.create<typeof made, { id: string }>({ model: 'organization', data: made })
      const member = { userId: user.id, organizationId: id, role: 'member', createdAt: new Date() }
      await adapter.create({ model: 'member', data: member })

      const { Auth, browser } = await start(database)
      const page = browser()
      const logIn = async () => (await page.call('LogIn', loginOf(greta))).body
      expect(await logIn()).toMatchObject({ workspace: { id, name: 'Aster Group' }, role: 'member', branches: [] })
      await Auth.addMember({ personId: user.id, workspaceId: id, role: 'owner', within: berlin })
      await Auth.createTables()
      expect(await logIn()).toMatchObject({ role: 'member', branches: [{ role: 'owner', within: berlin }] })
    })
  })
}

it('leaves no branch behind when a removal fails halfway and is repeated, also without foreign keys', async () => {
  for (const enableForeignKeyConstraints of [true, false]) {
    const database = new DatabaseSync(':memory:', { enableForeignKeyConstraints })
    const { Auth, place, logIn, branchRoles } = await twoPeople(await start(database))
    const { adapter } = await Auth.native.$context
    for (const step of ['delete', 'deleteMany'] as const) {
      await Auth.addMember({ ...place, role: 'owner', within: berlin })
      const broken = vi.spyOn(adapter, step).mockRejectedValueOnce(new Error('lost'))
      await expect(Auth.removeMember(place)).rejects.toThrow('lost')
      broken.mockRestore()
      await Auth.removeMember(place)
      expect(await branchRoles()).toEqual([])
      await Auth.addMember({ ...place, role: 'member' })
      expect(await logIn()).toMatchObject({ role: 'member', branches: [] })
    }
  }
})
