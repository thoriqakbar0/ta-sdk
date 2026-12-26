import { auth, type AuthOptions, type Me } from '@ta-sdk/auth'
import { AccessEvidence } from '@ta-sdk/core'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'

const address = 'https://classes.example'
const browse = ['ListWorkshop', 'FindWorkshop']
const member = [...browse, 'BookWorkshop']

export const sessions = async (database: AuthOptions['database']) => {
  const Auth = auth({
    database,
    address,
    secret: 'local-workshop-tests-only-0123456789',
    roles: {
      owner: [...member, 'CreateWorkshop', 'UpdateWorkshop', 'DeleteWorkshop'],
      member,
    },
  })
  await Auth.createTables()
  const post = async (operation: string, input: object, cookie = '') => {
    const response = await Auth.fetch(new Request(`${address}/api/auth/${operation}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: address, cookie },
      body: JSON.stringify(input),
    }))
    if (!response.ok) throw new Error(`${operation} failed with ${response.status}`)
    return response
  }
  const enter = async (operation: 'SignUp' | 'LogIn', name: string) => {
    const response = await post(operation, {
      ...(operation === 'SignUp' && { name }),
      email: `${name}@example.com`,
      password: `${name} has a password`,
    })
    const cookie = response.headers.getSetCookie().map((one) => one.split(';')[0]).join('; ')
    const { person, workspace } = await response.json() as Me
    return { cookie, personId: person.id, workspaceId: workspace.id }
  }
  const admin = await enter('SignUp', 'ana')
  const other = await enter('SignUp', 'zoe')
  const { personId } = await enter('SignUp', 'ben')
  const place = { personId, workspaceId: admin.workspaceId }

  // Only Ana's workspace is public. A failed session check must never become a guest pass.
  const evidence = Layer.effect(AccessEvidence, Effect.gen(function* () {
    const signedIn = yield* AccessEvidence
    const guest = { actor: { id: 'guest', scope: admin.workspaceId }, grants: new Set(browse) }
    return {
      resolve: (headers) =>
        headers.cookie === undefined ? Effect.succeed(guest) : signedIn.resolve(headers),
    }
  })).pipe(Layer.provide(Auth.evidence))

  return {
    evidence,
    admin: admin.cookie,
    other: other.cookie,
    join: async () => {
      await Auth.addMember({ ...place, role: 'member' })
      return (await enter('LogIn', 'ben')).cookie
    },
    revoke: () => Auth.removeMember(place),
    logout: (cookie: string) => post('LogOut', {}, cookie),
  }
}
