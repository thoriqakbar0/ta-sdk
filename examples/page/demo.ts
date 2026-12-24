import type { auth } from '@ta-sdk/auth'
import { client } from '@ta-sdk/interop/client'

/** Somebody to try an example as. */
export interface DemoPerson {
  readonly name: string
  readonly email: string
  readonly password: string
  /** Their role in the whole workspace. */
  readonly role?: string
}

interface Place {
  readonly personId: string
  readonly workspaceId: string
}

type Auth = Omit<ReturnType<typeof auth>, 'addMember'> & {
  readonly addMember: (member: Place & { role: any }) => Promise<unknown>
}

/**
 * Signs everybody up, and puts whoever has a role in the workspace of the first, who owns it. Gives the
 * cookie of that one, and `placeOf` for a role that can only be given later.
 */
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
  const places = new Map<string, Place>()
  for (const member of members) {
    const { person } = await signUp(member)
    const place = { personId: person.id, workspaceId: workspace.id }
    places.set(member.name, place)
    if (member.role) await app.addMember({ ...place, role: member.role })
  }
  const placeOf = (name: string): Place => {
    const place = places.get(name)
    if (!place) throw new Error(`The demo has no ${name}.`)
    return place
  }
  return { cookie: cookieOfOwner, placeOf }
}

/** A day such as `2027-01-31`, counted from today. */
export const dayInDays = (days: number) =>
  new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10)
