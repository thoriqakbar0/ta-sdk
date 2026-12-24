import type { auth } from '@ta-sdk/auth'
import { client } from '@ta-sdk/interop/client'

/** Sign up, log in and log out, which are the same in every app. */
export const account = client<ReturnType<typeof auth>>('/api/auth')
