import { serve } from 'example-page/server.ts'
import { addDemo, people } from './demo.ts'
import { Api, App, Auth } from './organisation.ts'

const folder = import.meta.dirname
await serve({ name: 'organisation', folder, api: Api, app: App, auth: Auth, people, addDemo })
