import { start } from 'example-page/start.tsx'
import { organisation } from './api.ts'
import { App } from './app.tsx'

start(organisation, <App />)
