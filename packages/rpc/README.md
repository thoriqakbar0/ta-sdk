# @ta-sdk/rpc

Lets programs outside your app run its operations, and only the ones you list.

- `api` from `@ta-sdk/rpc/http` serves them over [HTTP](#http), for a web page
  or another service. `client` from `@ta-sdk/rpc/client` [calls them](#typed-client)
  with every input and result typed.
- `mcp` from `@ta-sdk/rpc/agent` serves them to [AI agents](#ai-agents) over the
  Model Context Protocol (MCP). It needs no AI provider.

Not published, and still experimental: names and signatures may change.

## HTTP

Pass a model’s exposed operations to `api`. Serve the resulting handler in any
runtime that supports web requests and responses.

```ts
const Api = api('Crm', [expose(Deal, ['create', 'list', 'win'])])

const { fetch, dispose } = Api.serve(App) // (request: Request) => Promise<Response>
```

That is three routes and no others: `POST /CreateDeal`, `POST /ListDeal` and
`POST /WinDeal`. Each is named after the grant it needs, except the reads that share
one: `FirstDeal`, `CountDeal`, `ExistsDeal` and `AggregateDeal` need `ListDeal`, and `ListDeletedDeal`
needs `RestoreDeal`. The JSON body is the
operation's input, and the JSON reply is its result:

```http
POST /WinDeal
Authorization: Bearer ana
Content-Type: application/json

{ "id": "deal_…", "revision": 1 }
```

```http
409 Conflict

{
  "code": "Conflict",
  "message": "The record changed since you read it.",
  "next": "Read it again, among the deleted ones if it was deleted, then retry with its new revision."
}
```

- **Who is calling.** `AccessEvidence` reads the headers of each request, with
  their names in lower case. Nothing in the body can change who that is. For people who
  log in, `Auth.evidence` from [@ta-sdk/auth](../auth/README.md) does it.
- **Status.** 200 with the result, or a refusal whose `code` decides the status:

  | Status | Code |
  | --- | --- |
  | 400 | `InvalidInput`, or `InvalidJson` when the body is not JSON |
  | 403 | `AccessDenied`, also when nobody is signed in |
  | 404 | `NotFound` for a record, `UnknownOperation` for a path |
  | 405 | `MethodNotAllowed`, for anything but `POST` |
  | 409 | `Conflict` |
  | 413 | `BodyTooLarge`, above 1 MiB |
  | 415 | `UnsupportedContentType`, for anything but `application/json` |
  | 422 | Any other public code, such as your own `DealNotOpen` |
  | 500 | No code. The reply says only `Something went wrong.`, and your log says what |

- **Other sites.** A form on another site cannot post here, because it cannot send
  `application/json`. There are no CORS headers, so scripts on other sites are
  refused by the browser.
- **Path.** `api('Crm', [...], { path: '/api' })` gives `POST /api/WinDeal`. A query
  string is ignored.
- **Running it.** `fetch` uses only web standards, so it fits any server that has
  `Request` and `Response`. It has run on Node, not yet on Cloudflare. The app
  starts on the first request. If it cannot start, every request gets 500 until
  you restart it. `dispose` stops it. If your own Effect server already
  runs the app, use `Api.handle(request)` instead.

- **Drawing a page from it.** `Api.outline` lists every operation as plain JSON: its model,
  the fields a caller reads, what they fill in, and what an action always sets. Private
  fields are left out. `undescribed` marks an action that takes more than the outline can say,
  such as a list. `within` names the link that decides which branch a record is in, for a model with
  [`.access`](../db/README.md#work-in-one-branch). No route gives it out, so you decide who sees what the API offers.

## Typed client

A page or another service calls the API as functions, named like its routes:

```ts
import { client } from '@ta-sdk/rpc/client'
import type { Api } from './crm.ts'

const crm = client<typeof Api>('/api', { headers: () => ({ authorization: `Bearer ${token}` }) })

const { items } = await crm.ListDeal({ where: { stage: 'open' }, orderBy: { amount: 'desc' } })

const win = async ({ id, revision }: (typeof items)[number]) => {
  try {
    await crm.WinDeal({ id, revision })
  } catch (error) {
    if (crm.WinDeal.refused(error) && error.code === 'Conflict') location.reload()
    else throw error
  }
}
```

Nothing is generated. The types come from the `Api` your server runs, and
`import type` keeps the server's code out of the browser. Rename an action, and
every call to it stops compiling.

- **What it takes.** The same input as the [HTTP](#http) route, and nothing more.
  Passing a whole record, as in `crm.WinDeal(deal)`, does not compile: pass its
  `id` and `revision`. An id from elsewhere, such as the page's address, is plain text
  to TypeScript, so cast it. The app checks it.
- **What JSON would lose.** `NaN` and an invalid `Date` would arrive as `null` and empty
  the field. An `undefined` condition would vanish and match everything. The client
  refuses all three with `InvalidInput` and sends nothing. Only at the top level does
  `undefined` count as left out, as in `ListDeal({ after: undefined })`.
- **What it gives.** Plain data, without action methods. A moment such as
  `createdAt` is ISO text, because that is what JSON holds. You may send a `Date`.
  Replies are not checked against the types, so deploy the page and the app together.
- **When the app says no.** The promise rejects with `Refused`: a `code`, a
  `message` and `next` that are safe to show, and sometimes a `detail`.
  `crm.WinDeal.refused(error)` tells whether that call was refused, and a misspelled
  `code` after it does not compile. `code` is `undefined` when the app itself is at
  fault. The type also lists an action's error that has no public message, but such an
  error arrives without its code.
- **When nobody answers.** The promise rejects with `NoAnswer`, also when a proxy answers
  in the app's place. A change may still
  have gone through, so read the record again before you repeat it. The client never
  repeats a call by itself.
- **Who is calling.** `headers` can be a function. It is asked before each call.
- **Stopping.** `crm.ListDeal(input, { signal })` takes an `AbortSignal`. The
  promise rejects with the signal's own reason. If nothing was sent yet, nothing is.
  Otherwise the app may still finish what it started.
- **Its name.** `crm.WinDeal.operation` is `'WinDeal'`, for code that takes any operation,
  such as the hooks of [@ta-sdk/react](../react/README.md).
- **In one process.** `client<typeof Api>('http://localhost/api', { fetch })` with the
  `fetch` of `Api.serve(App)` runs the same checks with no network, which suits tests.

## AI agents

The [stdio test fixture](../interop/test/contact-tools.ts) runs this server.

```ts
import { AccessEvidence, error } from '@ta-sdk/core'
import { boolean, createTables, email, expose, model, models, text } from '@ta-sdk/db'
import { SQLite } from '@ta-sdk/db/sqlite'
import { mcp } from '@ta-sdk/rpc/agent'
import { Effect, Layer } from 'effect'

const AlreadyArchived = error('AlreadyArchived', {
  message: 'This contact is already archived.',
  next: 'Leave it as it is.',
})

const Contact = model('Contact', {
  name: text.min(2).max(100).editable(),
  email: email.unique().editable(),
  archived: boolean.default(false).readonly(),
}).actions({
  rename: { set: ['name'] },
  archive: {
    errors: [AlreadyArchived],
    *run(contact) {
      if (contact.archived) return yield* AlreadyArchived()
      return { archived: true }
    },
  },
})

// An agent can run these five operations and nothing else.
const Tools = mcp('Crm', [
  expose(Contact, ['create', 'find', 'list', 'rename', 'archive']),
])

// Who holds which token, and what they may do. It is asked on every call.
const Access = Layer.succeed(AccessEvidence, {
  resolve: ({ token }) =>
    Effect.succeed(
      token === 'sales-agent'
        ? {
            actor: { id: 'sales-agent' },
            grants: new Set(['CreateContact', 'FindContact', 'ListContact', 'RenameContact']),
          }
        : undefined,
    ),
})

const App = models('Crm', [Contact]).pipe(
  Layer.provide(Access),
  Layer.provideMerge(Layer.effectDiscard(createTables([Contact]))),
  Layer.provide(SQLite.layer({ filename: ':memory:' })),
)

await Tools.stdio({ headers: { token: process.env['CRM_TOKEN'] ?? '' } }).pipe(
  Effect.provide(App),
  Effect.runPromise,
)
```

An MCP client starts it as a process. From this folder:

```json
{
  "mcpServers": {
    "crm": {
      "command": "node",
      "args": ["../interop/test/contact-tools.ts"],
      "env": { "CRM_TOKEN": "sales-agent" }
    }
  }
}
```

The agent sees `CreateContact`, `FindContact`, `ListContact`, `RenameContact` and
`ArchiveContact`. Each tool is named after the grant it needs. This token has no
grant to archive, so that call is refused:

```json
{
  "code": "AccessDenied",
  "message": "You may not run this operation.",
  "next": "Do not retry. Ask whoever runs this app to allow it."
}
```

Exposure, input, filters, replies and refusals work the same over HTTP.

- **Exposure.** Only the operations you name are listed or can be called. A
  misspelled name is a type error, and throws when declared.
- **Access.** Exposing gives no permission. `AccessEvidence` is asked on every
  call, so a revoked grant stops the next one.
- **Who is calling.** Over MCP you set `headers`, and `AccessEvidence` reads them. Every
  client of that server acts as that caller. Nothing the agent sends can change it.
- **Input.** Changing a record takes its `id` and the `revision` last read, as in
  code. New values go under `changes` for `update`, and under `input` for an
  action. Moments are full ISO text with a zone, such as `2026-12-23T09:30:00Z`.
  Anything less is refused.
- **Filters.** `list`, `first`, `count` and `exists` take a `where`, and the first two
  an `orderBy`, with the same conditions as in code. All four need the grant to list,
  and their tools are named `ListContact`, `FirstContact`, `CountContact` and
  `ExistsContact`.
- **Adding up.** Expose `aggregate`, and `AggregateDeal` calculates in the database what a caller
  could only guess from one page of a list. It needs the grant to list too. Its input is plain data,
  and each result comes back under the name it was given:

  ```ts
  const { won, all } = await crm.AggregateDeal({
    where: { ownerId },
    aggregates: {
      won: { kind: 'sum', field: 'amount', where: { stage: 'won' } },
      all: { kind: 'count' },
    },
  }) // each is a number, a text or null
  ```

  `kind` is `count`, `sum`, `avg`, `min` or `max`. The rules are
  [the same as in code](../db/README.md). A lowest or highest moment is ISO text. A sum
  that cannot be given correctly is refused with `SumTooLarge`.
- **Replies.** Public fields only. `list` gives a page,
  `{ items, hasMore, nextCursor }`, of 50 records, or up to 250 with `limit`. For the next
  page the agent repeats the call with `nextCursor` as `after`. `count` gives
  `{ count }`, `exists` gives `{ exists }`, and `delete` and `forceDelete` give
  `{ deleted }` with the id.
- **Deleted records.** A model with
  [`.recoverable()`](../db/README.md#delete-and-bring-back) can also expose `restore`,
  `forceDelete` and `listDeleted`. Restoring takes the `id` and the `revision` that
  `ListDeletedContact` shows, because deleting raised the revision. Listing deleted
  records needs the grant `RestoreContact`.
- **Refusals.** A refused call has `isError`, a `code`, a `message`, often what to
  do `next`, and sometimes a `detail`, such as
  `name: Expected a string with at least 2 code points`. Give your own errors a
  `next` with `error('Code', { message, next })`.
  When a private field is what failed, the agent is told not to retry.
  `StillReferenced` names the models that point to the record, exposed or not, but for a role in one branch
  only those with a record in the branches that allow the delete.
- **What stays hidden.** A failure without a public message, and any bug, reads
  `Something went wrong.` with no code. Your log names it. Descriptions never name
  private fields or private codes. If an action's own `input` asks for a private
  field, the agent sees that input's name, because it has to send it.
- **Hints.** Reading is marked read-only, creating as not destructive, and deleting
  as destructive. On a recoverable model, `delete` and `restore` are not destructive and
  `forceDelete` is. `update` and actions keep MCP's default, which is destructive,
  because they replace values.
- **Logs.** Standard output carries the protocol. Effect's logs go to standard
  error. Do not call `console.log` in code the server runs.

`Tools.stdio` runs until the client leaves. `Tools.layer` registers the same tools
on an Effect `McpServer` that you run yourself. Its `headers` are fixed too, so do
not put it on a server that several people share.

Any package can supply operations: `api` and `mcp` take anything that fits
`ExposedOperation` from `@ta-sdk/core`. `expose` from `@ta-sdk/db` makes them from
a model.

## Not built yet

Loading related records over HTTP or MCP. An OpenAPI description of the HTTP API. An app CLI. MCP
resources and prompts.

## Bind actions to a record

```ts
import { records } from '@ta-sdk/rpc/client'

let generation = 0
const find = records(api.FindPage, { rename: api.RenamePage }, () => generation)
const page = await find(id)
const updated = await page.rename({ title: 'Pricing' })
```

Increment `generation` before changing workspace or session, even if you later
switch back. A stale handle or reply throws `WorkspaceChanged`. On the server,
still verify the expected workspace and grant on each request. A dispatched
write can finish in the original workspace.

The action sends the snapshot ID and revision. Keep `updated` for the next edit.
The original handle stays stale. Methods never appear in JSON. Bind only actions
that take a record version and return that record. Field names are reserved.
An action accepts a second argument such as `{ signal }` and keeps the named
call's `.refused(error)` guard. After a lost response, read again before retrying.
