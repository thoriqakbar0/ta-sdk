import { client } from '@ta-sdk/interop/client'
import { readModels } from '@ta-sdk/react'
import type { Api, Auth } from '../crm.ts'

// Every call is checked against the app: its name, its input and its result. The browser
// sends the session cookie along, and no script can read it.
export const crm = client<typeof Api>('/api')
export const account = client<typeof Auth>('/api/auth')

const outline: typeof Api.outline = await (await fetch('/outline')).json()

/** What each model of the app has to show. Every page is drawn from this. */
export const models = readModels(outline, crm)
