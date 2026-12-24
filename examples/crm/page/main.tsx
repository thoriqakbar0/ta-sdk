import { start } from 'example-page/start.tsx'
import { crm } from './api.ts'
import { App } from './app.tsx'

start(crm, <App />)
