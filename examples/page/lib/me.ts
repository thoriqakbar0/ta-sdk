import { type Model, type OutputOf, useSession } from '@ta-sdk/react'
import type { account } from '../account.ts'

/** Who is logged in: the person, their workspace and their roles. */
export type Me = OutputOf<typeof account.WhoAmI>

export const useMe = () => useSession<Me>()

/** Whether this person sees all records of a model, and not only those of their branches. */
export const useSeesAll = ({ list }: Pick<Model, 'list'>): boolean => {
  const session = useMe()
  return session.status !== 'loggedIn' || session.me.grants.includes(list.operation)
}
