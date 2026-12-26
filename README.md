# ta-sdk

Build multi-tenant TypeScript apps with [Effect](https://effect.website) and
[Alchemy](https://alchemy.run). Define fields, validation and actions on a model.
Choose which operations clients can call. The server checks permissions and record
revisions on every change.

The packages are experimental and available in this workspace. They haven’t been
published to npm.

## Start with a model

A page has a title and a publication state. Callers can edit the title. Only the
`publish` action can change the publication state.

```ts
import { boolean, expose, model, text } from '@ta-sdk/db'
import { api } from '@ta-sdk/rpc/http'

export const Page = model('Page', {
  title: text.min(1).max(120).editable(),
  published: boolean.default(false).readonly(),
}).actions({
  rename: { set: ['title'] },
  publish: { set: { published: true } },
})

export const Api = api('Publishing', [
  expose(Page, ['create', 'find', 'list', 'rename', 'publish']),
], { path: '/api' })
```

`expose` creates the API contract. A caller still needs the `PublishPage` grant
to publish. A reader with only `ListPage` and `FindPage` can browse pages in
their workspace.

For persistence, register the model with `models('Publishing', [Page])` and
provide [SQLite or Cloudflare D1](packages/db/README.md) and
[access evidence](packages/auth/README.md). `Api.serve(App)` gives you a
standard `fetch` handler and a `dispose` function for shutdown.

## Call an action

Import the server contract as a type. The browser gets typed calls without
bundling the server or generating a client.

```ts
import { client, records } from '@ta-sdk/rpc/client'
import type { Api } from './app.ts'

const api = client<typeof Api>('/api')
let generation = 0
const findPage = records(api.FindPage, {
  rename: api.RenamePage,
  publish: api.PublishPage,
}, () => generation)

const draft = await api.CreatePage({ title: 'Getting started' })
const page = await findPage(draft.id)
const renamed = await page.rename({ title: 'Quick start' })
await renamed.publish()
```

Each action returns a fresh record. Reusing `page` after a successful rename
sends its old revision and gets a `Conflict`. Read again before retrying.
Increment `generation` before changing accounts or workspaces so old handles
and late replies are discarded. The server still checks each request.

## Choose the packages you need

| Package | Use it for |
| --- | --- |
| [@ta-sdk/core](packages/core/README.md) | Caller identity, permissions and public errors |
| [@ta-sdk/db](packages/db/README.md) | Models, relationships, typed JSON fields, queries and atomic writes |
| [@ta-sdk/auth](packages/auth/README.md) | Sessions, workspaces and roles scoped to a branch |
| [@ta-sdk/rpc](packages/rpc/README.md) | HTTP, typed clients, record actions and optional application tools |
| [@ta-sdk/react](packages/react/README.md) | React hooks for queries, actions and session changes |
| [@ta-sdk/interface](packages/interface/README.md) | Reusable screens, replaceable list layouts and optional styles |
| [@ta-sdk/cli](packages/cli/README.md) | Local source generation and catalog checks |
| [@ta-sdk/interop](packages/interop/README.md) | Read-only developer inspection over MCP |

## Developer tools

In an app that uses the workspace CLI, `ta make:model Page` creates `Page.ts`
and refuses to overwrite an existing file. Add a [developer catalog](packages/interop/README.md)
in `ta.config.ts` to enable `ta check` and `ta inspect Page`.

Developer MCP exposes only `InspectModel`. It can describe an action without
running it. To let an agent operate an app, explicitly register the permitted
operations with [the application runtime](packages/rpc/README.md#ai-agents).

## Work on the SDK

Use Node.js 24 or newer and the pnpm version pinned in [package.json](package.json).

```sh
pnpm install --frozen-lockfile
pnpm ta --help
pnpm typecheck
pnpm test
```

Tests use temporary SQLite databases and local D1 emulation. No Cloudflare
account is required. See the [specification](SPEC.md), [roadmap](TODO.md) and
[changelog](CHANGELOG.md) for design decisions, planned work and breaking changes.
