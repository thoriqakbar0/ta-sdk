# @ta-sdk/interop

Developer tools can inspect a model without running its actions. The server gives
each developer a catalog of public outlines and a list of operation names they
may see. Use a separate server per developer and refresh the grants when access
changes. Never put private definitions, credentials or records in a catalog.

In a trusted app, export this from `ta.config.ts`, changing the import to your API.

```ts
import { Api } from './app.ts'

export const catalog = {
  outline: Api.outline,
  grants: new Set(['FindPage', 'RenamePage']),
}
```

In your app directory, run `ta inspect Page` and `ta check`. The check validates
catalog names and grants.

## Connect an editor

```ts
import { mcp } from '@ta-sdk/interop/mcp'
import { Effect } from 'effect'
import { catalog } from './ta.config.ts'

await Effect.runPromise(mcp('Developer', catalog).stdio({ headers: {} }))
```

Only `InspectModel` is registered. Give it `{ "model": "Page" }`. An unknown
or hidden model returns an empty list. Descriptions can be incomplete for custom
Effect schemas. The server receives no operation handlers, database or CLI.
A request to call `RenamePage` directly fails even if its description is visible.

## Upgrading

- Move application imports from `@ta-sdk/interop/client` and
  `@ta-sdk/interop/http` to [@ta-sdk/rpc](../rpc/README.md) using the same suffix.
- If you deliberately serve application operations to an agent, import
  `mcp` from `@ta-sdk/rpc/agent` and keep the existing access checks. Use a
  separate process from the developer tools.
- Only the local [ta command](../cli/README.md) generates source.
