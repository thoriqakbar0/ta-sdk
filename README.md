# ta-sdk

ta-sdk is a model-driven TypeScript framework for building multi-tenant web apps.

You define your data and what you can do with it in TypeScript models.
For example, the `Contact` model defines a name, an email address, and a
`rename` action that can change only the name.

You choose which actions to expose to web pages and AI agents. Both use
the same business rules. The server checks permissions on every request
and keeps each team's data separate.

## Get started

- [SQLite quickstart](https://github.com/thoriqakbar0/ta-sdk/blob/thor/model-rpc-trial/docs/quickstart.md).
  Save a contact locally and see why an editor can't delete it.
- [CRM tutorial](https://sdk.ta-0.com/tutorial/).
  Keep each company's contacts separate and test a rule that lets editors delete contacts.

## Set up the SDK for both guides

Use the `thor/model-rpc-trial` branch for the [published guides](https://sdk.ta-0.com/).
It includes the `ta` command-line tool.
The `main` branch has an earlier [CRM example](examples/crm/README.md)
without the CLI.

Use Node.js 24 or later and pnpm 12.30.1. The packages are experimental
and available from source.

```sh
git clone --branch thor/model-rpc-trial https://github.com/thoriqakbar0/ta-sdk.git
cd ta-sdk
pnpm install --frozen-lockfile
pnpm ta --help
```

When the help output lists `new` and `make:model`, you're ready to create
the contacts app in the quickstart.

## How a business rule changes

In the [CRM tutorial](https://sdk.ta-0.com/tutorial/), each company has a
workspace. Two companies can store the same email address, but each company
sees only its own contacts.

Only owners can delete contacts. When the sales team asks to give editors
the same permission, the developer needs to know which file controls access.

| File | What it controls |
| --- | --- |
| `models/contact.ts` | Which fields a contact has and how users can change them |
| `api.ts` | Which operations the app exposes over HTTP |
| `rules/workspace.ts` | Which operations each role can run |

The contact model defines the fields and a `rename` action. The action can
change only the name.

```ts
import { email, model, text } from '@ta-sdk/db'

export const Contact = model('Contact', {
	name: text.min(2).max(100).editable(),
	email: email.unique().editable(),
}).actions({
	rename: { set: ['name'] },
})
```

The API already exposes `DeleteContact`. The developer adds that permission
to the editor role in `rules/workspace.ts`.

```diff
 const viewer = ['ListContact', 'FindContact']
-const editor = [...viewer, 'CreateContact', 'RenameContact']
+const editor = [...viewer, 'CreateContact', 'RenameContact', 'DeleteContact']
```

The client still calls `DeleteContact({ id, revision })`. The server uses
the [Better Auth session](https://sdk.ta-0.com/guides/auth/) to identify
the caller and the active workspace.

The [tutorial tests](https://sdk.ta-0.com/tutorial/#5-change-the-rule)
show exactly what changes.

| Delete request | Before | After |
| --- | --- | --- |
| An editor deletes a current contact in the same workspace | `AccessDenied` | Deleted |
| A viewer tries to delete a contact | `AccessDenied` | `AccessDenied` |
| An owner tries to delete another company’s contact | `NotFound` | `NotFound` |
| An owner submits an outdated revision | `Conflict` | `Conflict` |

## What a coding agent can inspect

Before adding a **Delete** button, a coding agent can use `ta inspect Contact`
to find the operation, its inputs, and its possible errors. The agent can
see that the button needs both the contact ID and the revision without
reading a customer record.

The [CLI](https://sdk.ta-0.com/reference/ta/) and the
[developer MCP server](https://sdk.ta-0.com/reference/interop-mcp/) read the
same catalog in `ta.config.ts`. Inspection is read-only.

To let an agent perform actions on a user’s behalf, expose selected operations
as [application tools](https://sdk.ta-0.com/reference/rpc-agent/).
The same workspace rules apply.

## Framework design

ta-sdk uses [Alchemy](https://alchemy.run) and [Effect](https://effect.website).
See the [API reference](https://sdk.ta-0.com/reference/) for package details.
The [product specification](SPEC.md) describes the framework design.
The [roadmap](TODO.md) tracks planned work.
