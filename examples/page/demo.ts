import type { auth } from '@ta-sdk/auth'
import { client } from '@ta-sdk/interop/client'

/** Somebody to try an example as. Without a role, they own the workspace. */
export interface DemoPerson {
  readonly name: string
  readonly email: string
  readonly password: string
  readonly role?: string
}

type Auth = Omit<ReturnType<typeof auth>, 'addMember'> & {
  readonly addMember: (member: { personId: string; workspaceId: string; role: any }) => Promise<unknown>
}

/** Signs everybody up, puts them in the workspace of the first, and gives the cookie of that one. */
export const addPeople = async (app: Auth, [owner, ...members]: ReadonlyArray<DemoPerson>) => {
  await app.createTables()
  let cookie = ''
  const account = client<ReturnType<typeof auth>>('http://localhost:1/api/auth', {
    fetch: async (request) => {
      const reply = await app.fetch(request)
      cookie = reply.headers.getSetCookie().map((one) => one.split(';')[0]).join('; ')
      return reply
    },
  })
  const signUp = ({ name, email, password }: DemoPerson) => account.SignUp({ name, email, password })
  const { workspace } = await signUp(owner!)
  const cookieOfOwner = cookie
  for (const member of members) {
    const { person } = await signUp(member)
    await app.addMember({ personId: person.id, workspaceId: workspace.id, role: member.role })
  }
  return cookieOfOwner
}

/** A day such as `2027-01-31`, counted from today. */
export const dayInDays = (days: number) =>
  new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10)
