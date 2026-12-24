import { type AuthOptions, memberOperations } from '@ta-sdk/auth'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { startWith } from './start.ts'

const berlin = 'unit_berlin'
const london = 'unit_london'
const roles = {
  owner: ['ListDeal', ...memberOperations],
  // May run everything, also these three, but gets it only in a branch below.
  manager: ['ListDeal', ...memberOperations],
  member: ['ListDeal'],
  // Takes people out, and gives nobody a role.
  guard: ['ListMembers', 'RemoveMember'],
}
type Role = keyof typeof roles

/** What each person has when a test starts. Greta has only a branch, and Zoe is in another company. */
const usual: Readonly<Record<string, Role>> = { ana: 'owner', ben: 'owner', cleo: 'member', gus: 'guard' }
const names = [...Object.keys(usual), 'greta', 'zoe']

export const open = async (database: AuthOptions['database']) => {
  const { Auth, browser } = await startWith(database, { roles })
  const signUp = async (name: string) => {
    const { call } = browser()
    const login = { email: `${name}@example.com`, password: 'a long password' }
    const { person, workspace } = (await call('SignUp', { name, ...login })).body
    return { name, id: person.id as string, email: login.email, workspaceId: workspace.id as string, call, login }
  }
  const people = Object.fromEntries(await Promise.all(names.map(async (name) => [name, await signUp(name)] as const)))
  const { workspaceId } = people['ana']!
  const { adapter } = await Auth.native.$context
  const reset = async () => {
    const greta = { personId: people['greta']!.id, workspaceId }
    await Promise.all([
      ...Object.entries(usual).map(async ([name, role]) => {
        const place = { personId: people[name]!.id, workspaceId }
        await Auth.addMember({ ...place, role })
        await Promise.all([berlin, london].map((within) => Auth.removeMember({ ...place, within })))
      }),
      Auth.removeMember(greta).then(() => Auth.addMember({ ...greta, role: 'manager', within: berlin })),
    ])
  }
  await reset()
  await Promise.all([...Object.keys(usual), 'greta'].map((name) => people[name]!.call('LogIn', people[name]!.login)))
  return {
    Auth,
    adapter,
    people,
    workspaceId,
    reset,
    /** Runs an operation as somebody. */
    as: (name: string, operation: string, input: object = {}, headers?: Record<string, string>) =>
      people[name]!.call(operation, input, headers),
    id: (name: string) => people[name]!.id,
    /** Everybody's roles as the database has them, such as `{ ana: 'owner', greta: 'manager in unit_berlin' }`. */
    held: async () => {
      const where = [{ field: 'organizationId', value: workspaceId }]
      const members = await adapter.findMany<{ id: string; userId: string; role: string }>({ model: 'member', where })
      const branches = await adapter.findMany<{ memberId: string; role: string; within: string }>({ model: 'branchRole' })
      const said = members.map(({ id, userId, role }) => {
        const own = branches.filter(({ memberId }) => memberId === id).map((one) => `${one.role} in ${one.within}`)
        return [names.find((name) => people[name]!.id === userId), [role, ...own.sort()].filter(Boolean).join(', ')]
      })
      return Object.fromEntries(said) as Record<string, string>
    },
  }
}

const asStarted = { ana: 'owner', ben: 'owner', cleo: 'member', gus: 'guard', greta: 'manager in unit_berlin' }

/** What `ListMembers`, `AddMember` and `RemoveMember` do, on one database. */
export const checkMembers = (name: string, database: () => Promise<AuthOptions['database']>) =>
  describe(name, () => {
    let app: Awaited<ReturnType<typeof open>>
    beforeAll(async () => void (app = await open(await database())), 60_000)
    beforeEach(() => app.reset())
    afterEach(() => void vi.restoreAllMocks())

    /**
     * Runs two calls at the same moment. Both have been let in before either changes anything. Then the
     * `ahead` one makes its change, and the other goes on with what it was told before.
     */
    const race = async (calls: readonly [() => Promise<any>, () => Promise<any>], ahead: 0 | 1) => {
      const { transaction } = app.adapter
      const letIn: Array<() => void> = []
      let isFirstDone = () => {}
      const firstDone = new Promise<void>((done) => (isFirstDone = done))
      const spy = vi.spyOn(app.adapter, 'transaction').mockImplementation(async (work) => {
        const turn = letIn.length
        if (turn > 1) return transaction(work)
        await new Promise<void>((go) => {
          letIn.push(go)
          if (letIn.length === 2) letIn[ahead]!()
        })
        const done = await transaction(work)
        if (turn === ahead) {
          isFirstDone()
          letIn[1 - ahead]!()
        }
        return done
      })
      // The first is let in before the second starts, so that `ahead` means what it says.
      const one = calls[0]()
      await vi.waitFor(() => expect(letIn).toHaveLength(1), { timeout: 10_000 })
      const answers = await Promise.all([one, calls[1](), firstDone])
      spy.mockRestore()
      return answers.slice(0, 2).map((answer) => (answer!.status === 200 ? 'done' : (answer!.body.code as string)))
    }

    for (const ahead of [0, 1] as const) {
      describe(`when two act at the same moment and the ${ahead === 0 ? 'first' : 'second'} is ahead`, () => {
        const winner = ahead === 0 ? 'ana' : 'ben'
        const loser = ahead === 0 ? 'ben' : 'ana'
        /** What the two are told, when only the one ahead gets its way. */
        const only = (code: string) => (ahead === 0 ? ['done', code] : [code, 'done'])

        it('keeps exactly one owner when two remove each other', async () => {
          const { as, id, held } = app
          const remove = (by: string, whom: string) => () => as(by, 'RemoveMember', { personId: id(whom) })
          expect(await race([remove('ana', 'ben'), remove('ben', 'ana')], ahead)).toEqual(only('NotLoggedIn'))
          const { [loser]: _, ...rest } = asStarted
          expect(await held()).toEqual(rest)
        })

        it('does not let a removed owner remove another, also when a third one stays', async () => {
          const { as, id, held, Auth, workspaceId } = app
          await Auth.addMember({ personId: id('cleo'), workspaceId, role: 'owner' })
          const remove = (by: string, whom: string) => () => as(by, 'RemoveMember', { personId: id(whom) })
          expect(await race([remove('ana', 'ben'), remove('ben', 'ana')], ahead)).toEqual(only('NotLoggedIn'))
          expect(await held()).toMatchObject({ [winner]: 'owner', cleo: 'owner' })
        })

        it('keeps exactly one owner when two take the role from each other', async () => {
          const { as, id, held } = app
          const demote = (by: string, whom: string) => () => as(by, 'AddMember', { personId: id(whom), role: 'member' })
          expect(await race([demote('ana', 'ben'), demote('ben', 'ana')], ahead)).toEqual(only('AccessDenied'))
          expect(await held()).toEqual({ ...asStarted, [loser]: 'member' })
        })

        it('keeps exactly one owner when one removes and the other changes the role', async () => {
          const { as, id, held } = app
          const said = await race(
            [
              () => as('ana', 'RemoveMember', { personId: id('ben') }),
              () => as('ben', 'AddMember', { personId: id('ana'), role: 'member' }),
            ],
            ahead,
          )
          expect(said).toEqual(only(ahead === 0 ? 'NotLoggedIn' : 'AccessDenied'))
          const { ben: _, ...withoutBen } = asStarted
          expect(await held()).toEqual(ahead === 0 ? withoutBen : { ...asStarted, ana: 'member' })
        })

        it('gives and takes nothing in a branch in the name of an owner who was just removed', async () => {
          const { as, id, held } = app
          const removeAna = () => as('ben', 'RemoveMember', { personId: id('ana') })
          const give = () => as('ana', 'AddMember', { personId: id('ben'), role: 'manager', within: london })
          expect(await race([give, removeAna], ahead)).toEqual([ahead === 0 ? 'done' : 'NotLoggedIn', 'done'])
          const { ana: _, ...rest } = asStarted
          expect(await held()).toEqual(ahead === 0 ? { ...rest, ben: 'owner, manager in unit_london' } : rest)

          await app.reset()
          const take = () => as('ana', 'RemoveMember', { personId: id('greta'), within: berlin })
          expect(await race([take, removeAna], ahead)).toEqual([ahead === 0 ? 'done' : 'NotLoggedIn', 'done'])
          expect(await held()).toEqual(ahead === 0 ? { ...rest, greta: '' } : rest)
        })

        it('leaves no role behind when somebody leaves while they get one', async () => {
          const { as, id, held, adapter, workspaceId } = app
          const said = await race(
            [
              () => as('ana', 'AddMember', { personId: id('cleo'), role: 'manager', within: london }),
              () => as('ben', 'RemoveMember', { personId: id('cleo') }),
            ],
            ahead,
          )
          expect(said).toEqual([ahead === 0 ? 'done' : 'UnknownPerson', 'done'])
          expect(await held()).not.toHaveProperty('cleo')
          const left = await adapter.findMany<{ memberId: string }>({ model: 'branchRole' })
          expect(left.map(({ memberId }) => memberId)).toEqual([`${workspaceId}:${id('greta')}`])
        })
      })
    }

    it('shows, gives, changes and takes back, and each answer is the new list', async () => {
      const { as, id, held, people } = app
      const personOf = (name: string) => ({ id: id(name), name, email: people[name]!.email })
      const { body, status } = await as('ana', 'ListMembers')
      expect(status).toBe(200)
      expect(body).toEqual({
        members: [
          { person: personOf('ana'), role: 'owner', branches: [] },
          { person: personOf('ben'), role: 'owner', branches: [] },
          { person: personOf('cleo'), role: 'member', branches: [] },
          { person: personOf('greta'), branches: [{ role: 'manager', within: berlin }] },
          { person: personOf('gus'), role: 'guard', branches: [] },
        ],
      })
      const greta = { personId: id('greta') }
      const rolesOfGreta = async (operation: string, input: object) => {
        const { members } = (await as('ana', operation, input)).body
        expect(members).toEqual((await as('ana', 'ListMembers')).body.members)
        const { person, ...rest } = members.find(({ person }: any) => person.id === greta.personId)
        return rest
      }
      const inLondon = { role: 'member', within: london }
      const inBerlin = { role: 'manager', within: berlin }
      expect(await rolesOfGreta('AddMember', { ...greta, ...inLondon })).toEqual({ branches: [inBerlin, inLondon] })
      const changed = { ...inBerlin, role: 'member' }
      expect(await rolesOfGreta('AddMember', { ...greta, ...changed })).toEqual({ branches: [changed, inLondon] })
      expect(await rolesOfGreta('RemoveMember', { ...greta, within: berlin })).toEqual({ branches: [inLondon] })
      // Nobody has it there any more, and saying so again is fine.
      expect(await rolesOfGreta('RemoveMember', { ...greta, within: berlin })).toEqual({ branches: [inLondon] })
      expect(await rolesOfGreta('AddMember', { ...greta, role: 'guard' })).toEqual({ role: 'guard', branches: [inLondon] })
      expect((await as('greta', 'WhoAmI')).body).toMatchObject({ role: 'guard', branches: [inLondon] })

      const { members } = (await as('ana', 'RemoveMember', greta)).body
      expect(members.map(({ person }: any) => person.name)).toEqual(['ana', 'ben', 'cleo', 'gus'])
      expect(await held()).not.toHaveProperty('greta')
      expect((await as('greta', 'WhoAmI')).status).toBe(401)
    })

    it('refuses whoever does not hold the grant for the whole company', async () => {
      const { as, id, held, people } = app
      // Greta holds all three in Berlin, also about Berlin itself.
      for (const name of ['greta', 'cleo']) {
        for (const [operation, input] of [
          ['ListMembers', {}],
          ['AddMember', { personId: id('cleo'), role: 'owner', within: berlin }],
          ['AddMember', { personId: id('greta'), role: 'owner' }],
          ['RemoveMember', { personId: id('ben'), within: berlin }],
          ['RemoveMember', { personId: id('ben') }],
          // Not even whether the input fits is told.
          ['AddMember', { personId: 'nobody' }],
        ] as const) {
          const { status, body } = await as(name, operation, input)
          expect([status, body.code], `${name} ${operation}`).toEqual([403, 'AccessDenied'])
          expect(JSON.stringify(body)).not.toContain('@')
        }
      }
      // Each grant stands alone.
      expect((await as('gus', 'ListMembers')).status).toBe(200)
      expect((await as('gus', 'AddMember', { personId: id('cleo'), role: 'member' })).body.code).toBe('AccessDenied')
      expect(await held()).toEqual(asStarted)
      expect(people['greta']!.workspaceId).not.toBe(app.workspaceId)
    })

    it('answers only its own page, and nobody who is not logged in', async () => {
      const { as, id, held, Auth } = app
      const evil = { origin: 'https://evil.example' }
      const calls = [
        ['ListMembers', {}],
        ['AddMember', { personId: id('cleo'), role: 'owner' }],
        ['RemoveMember', { personId: id('cleo') }],
      ] as const
      for (const [operation, input] of calls) {
        expect((await as('ana', operation, input, evil)).body).toMatchObject({ code: 'AccessDenied', message: expect.stringMatching(/page/) })
        expect((await as('ana', operation, input, { origin: '' })).status).toBe(403)
        expect((await as('ana', operation, input, { cookie: '' })).body.code).toBe('NotLoggedIn')
        const request = new Request(`https://crm.example/api/auth/${operation}`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(input),
        })
        expect((await Auth.fetch(request)).status).toBe(401)
      }
      // What Better Auth is asked through is no way in.
      expect((await as('ana', 'ta-door')).status).toBe(404)
      expect(await held()).toEqual(asStarted)
    })

    it('answers about somebody of another company as about nobody, and takes no company from the input', async () => {
      const { as, id, held, people } = app
      const answersFor = async (personId: string) => [
        await as('ana', 'AddMember', { personId, role: 'member' }),
        await as('ana', 'AddMember', { personId, role: 'member', within: berlin }),
        await as('ana', 'RemoveMember', { personId }),
        await as('ana', 'RemoveMember', { personId, within: berlin }),
      ]
      const answers = await answersFor(id('zoe'))
      expect(answers).toEqual(await answersFor('nobody'))
      for (const { status, body } of answers) expect([status, body.code]).toEqual([404, 'UnknownPerson'])
      const elsewhere = { personId: id('zoe'), role: 'member', workspaceId: people['zoe']!.workspaceId }
      expect((await as('ana', 'AddMember', elsewhere)).body).toMatchObject({
        code: 'InvalidInput',
        detail: 'workspaceId: Not accepted here',
      })
      expect((await as('ana', 'ListMembers', { workspaceId: people['zoe']!.workspaceId })).body.code).toBe('InvalidInput')
      expect(JSON.stringify((await as('ana', 'ListMembers')).body)).not.toContain('zoe')
      const own = (await as('zoe', 'ListMembers')).body.members
      expect(own.map(({ person }: any) => person.name)).toEqual(['zoe'])
      expect(await held()).toEqual(asStarted)
    })

    it('leaves your own role for the whole company alone, and says why', async () => {
      const { as, id, held } = app
      for (const [operation, input] of [['AddMember', { role: 'member' }], ['RemoveMember', {}]] as const) {
        const { status, body } = await as('ana', operation, { personId: id('ana'), ...input })
        expect([status, body.code]).toEqual([409, 'OwnRole'])
        expect(body.message).toBe('You cannot change or take back your own role.')
      }
      expect(await held()).toEqual(asStarted)
      // A role of your own in a branch gives nothing away.
      expect((await as('ana', 'AddMember', { personId: id('ana'), role: 'member', within: berlin })).status).toBe(200)
      expect((await as('ana', 'RemoveMember', { personId: id('ana'), within: berlin })).status).toBe(200)
      expect(await held()).toEqual(asStarted)
    })

    it('keeps the last person who can give roles, and says why', async () => {
      const { as, id, held } = app
      // Gus may take people out, and gives no roles himself.
      expect((await as('gus', 'RemoveMember', { personId: id('ben') })).status).toBe(200)
      // Greta holds it in Berlin, which does not count.
      const { status, body } = await as('gus', 'RemoveMember', { personId: id('ana') })
      expect([status, body.code]).toEqual([409, 'LastToGiveRoles'])
      expect(body.message).toBe('This is the only person who can give roles to others.')
      expect((await as('gus', 'RemoveMember', { personId: id('cleo') })).status).toBe(200)
      expect(await held()).toEqual({ ana: 'owner', gus: 'guard', greta: 'manager in unit_berlin' })
    })

    it('names what does not fit, and never reads an empty branch as the whole company', async () => {
      const { as, id, held } = app
      const personId = id('cleo')
      for (const within of ['', null, 7]) {
        for (const [operation, input] of [['AddMember', { role: 'owner' }], ['RemoveMember', {}]] as const) {
          const { status, body } = await as('ana', operation, { personId, within, ...input })
          expect([status, body.detail]).toEqual([400, expect.stringMatching(/^within: Expected the ID of a record/)])
        }
      }
      for (const role of ['toString', '', undefined]) {
        const { body } = await as('ana', 'AddMember', { personId, role })
        expect(body.detail).toBe('role: Expected "owner" | "manager" | "member" | "guard"')
      }
      expect((await as('ana', 'RemoveMember')).body.detail).toBe('personId: Expected the ID of a person')
      expect(await held()).toEqual(asStarted)
    })
  })
