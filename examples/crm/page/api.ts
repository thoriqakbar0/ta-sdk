import { client } from '@ta-sdk/interop/client'
import { readModels } from '@ta-sdk/react'
import type { Api, Auth } from '../crm.ts'

// Every call is checked against the app: its name, its input and its result. The browser
// sends the session cookie along, and no script can read it.
export const crm = client<typeof Api>('/api')
export const account = client<typeof Auth>('/api/auth')

/** Reads what each model of the app has to show. Every page is drawn from this. */
export const loadModels = async () => {
  const response = await fetch('/outline')
  if (!response.ok) throw new Error(`/outline answered ${response.status}`)
  const outline: typeof Api.outline = await response.json()
  return readModels(outline, crm)
}
