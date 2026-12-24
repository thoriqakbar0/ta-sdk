import { client } from '@ta-sdk/interop/client'
import type { Api } from '../crm.ts'

// Every call is checked against the app: its name, its input and its result. The browser
// sends the session cookie along, and no script can read it.
export const crm = client<typeof Api>('/api')
