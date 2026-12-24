import { type OutputOf, useSession } from '@ta-sdk/react'
import type { account } from '../account.ts'

/** Who is logged in: the person, their workspace and their roles. */
export type Me = OutputOf<typeof account.WhoAmI>

export const useMe = () => useSession<Me>()
