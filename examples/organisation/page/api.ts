import { client } from '@ta-sdk/interop/client'
import type { Api } from '../organisation.ts'

/** Every operation of the app, typed. The browser sends the session cookie along. */
export const organisation = client<typeof Api>('/api')
