import { serve } from 'example-page/server.ts'
import { Api, App, Auth } from './crm.ts'
import { addDemo, people } from './demo.ts'

await serve({ name: 'CRM', folder: import.meta.dirname, api: Api, app: App, auth: Auth, people, addDemo })
