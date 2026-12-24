# @ta-sdk/interop

Lets programs outside your app run its operations. `@ta-sdk/interop/mcp` serves
them to AI agents over the Model Context Protocol (MCP). It needs no AI provider.
Not published, and still experimental: names and signatures may change.

This is a complete server, and it is [example/crm.ts](example/crm.ts):

```ts
import { AccessEvidence, error } from '@ta-sdk/core'
import { boolean, createTables, email, expose, model, models, text } from '@ta-sdk/db'
import { SQLite } from '@ta-sdk/db/sqlite'
import { mcp } from '@ta-sdk/interop/mcp'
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
      "args": ["example/crm.ts"],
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

- **Exposure.** Only the operations you name are listed or can be called. A
  misspelled name is a type error, and throws when declared.
- **Access.** Exposing gives no permission. `AccessEvidence` is asked on every
  call, so a revoked grant stops the next one.
- **Who is calling.** You set `headers`, and `AccessEvidence` reads them. Every
  client of that server acts as that caller. Nothing the agent sends can change it.
- **Input.** Changing a record takes its `id` and the `revision` last read, as in
  code. New values go under `changes` for `update`, and under `input` for an
  action. Moments are full ISO text with a zone, such as `2026-12-23T09:30:00Z`.
  Anything less is refused.
- **Filters.** `list`, `first`, `count` and `exists` take a `where`, and the first two
  an `orderBy`, with the same conditions as in code. All four need the grant to list,
  and their tools are named `ListContact`, `FirstContact`, `CountContact` and
  `ExistsContact`.
- **Replies.** Public fields only. `list` gives a page,
  `{ items, hasMore, nextCursor }`, of 50 records, or up to 250 with `limit`. For the next
  page the agent repeats the call with `nextCursor` as `after`. `count` gives
  `{ count }`, `exists` gives `{ exists }`, and `delete` gives
  `{ deleted }` with the id.
- **Refusals.** A refused call has `isError`, a `code`, a `message`, often what to
  do `next`, and sometimes a `detail`, such as
  `name: Expected a string with at least 2 code points`. Give your own errors a
  `next` with `error('Code', { message, next })`.
  When a private field is what failed, the agent is told not to retry.
  `StillReferenced` names the models that point to the record, exposed or not.
- **What stays hidden.** A failure without a public message, and any bug, reads
  `Something went wrong.` with no code. Your log names it. Descriptions never name
  private fields or private codes. If an action's own `input` asks for a private
  field, the agent sees that input's name, because it has to send it.
- **Hints.** Reading is marked read-only, creating as not destructive, and deleting
  as destructive. `update` and actions keep MCP's default, which is destructive,
  because they replace values.
- **Logs.** Standard output carries the protocol. Effect's logs go to standard
  error. Do not call `console.log` in code the server runs.

`Tools.stdio` runs until the client leaves. `Tools.layer` registers the same tools
on an Effect `McpServer` that you run yourself. Its `headers` are fixed too, so do
not put it on a server that several people share.

Any package can supply operations: `mcp` takes anything that fits
`ExposedOperation` from `@ta-sdk/core`. `expose` from `@ta-sdk/db` makes them from
a model.

## Not built yet

HTTP, where each request brings its own headers. An app CLI. MCP resources and
prompts.
