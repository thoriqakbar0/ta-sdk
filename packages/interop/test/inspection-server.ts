import { mcp } from '@ta-sdk/interop/mcp'
import { Effect } from 'effect'
import { catalog } from './catalog.ts'

await Effect.runPromise(mcp('Developer', catalog).stdio({ headers: {} }))
