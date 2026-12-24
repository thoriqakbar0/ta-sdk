# ta-sdk

Read this, then guess: Ana opens a deal that is already won, and tries to win it
again. What happens?

```ts
const DealNotOpen = error('DealNotOpen', 'This deal is already closed.')

const Deal = model('Deal', {
  title: text.min(2).editable(),
  amount: integer.min(0).editable(),
  stage: oneOf('open', 'won', 'lost').default('open').readonly(),
}).actions({
  win: {
    errors: [DealNotOpen],
    *run(deal) {
      if (deal.stage !== 'open') return yield* DealNotOpen()
      return { stage: 'won' }
    },
  },
})
```

She gets `DealNotOpen`, and nothing is written. She also can't set `stage`
herself, because it is `readonly`. And she can't win a deal at all without the
grant `WinDeal`.

That is the whole feature: the table, the types, the access check and the
failures come from this one declaration. You could answer from it without opening
another file.

**ta-sdk is a TypeScript SDK for building SaaS apps that people and AI agents can
predict by reading.** Think Laravel for TypeScript, built on
[Alchemy](https://alchemy.run) and [Effect](https://effect.website). If you read a
declaration and guess wrong, we treat that as a bug in the design.

## Ask the app, not the docs

`inspect` answers from the definition the app runs, so it can't go out of date:

```ts
console.log(String(inspect(Deal)))
```

```text
win needs the grant WinDeal
  takes    the record you read
  changes  whatever its `run` function returns
  fails    AccessDenied, InvalidInput, NotFound, Conflict, InvalidRecord, InvalidChange, DealNotOpen "This deal is already closed."
```

It also corrects a guess. Say Ana's copy is old and still shows the deal as open.
She gets `Conflict`, not `DealNotOpen`: a call runs only on the version she read,
so it never overwrites a change she hasn't seen.

## Use it

```ts
yield* Deal.create({ title: 'New website', amount: 5000 })

const biggest = yield* Deal.where({ stage: 'open' }).orderBy({ amount: 'desc' }).first()
const won = yield* biggest.win()

const websites = yield* Deal.where({ title: { contains: 'website' } }).list()
const { worth } = yield* Deal.where({ stage: 'won' }).aggregate({ worth: sum('amount') })
```

The database does the searching and the adding up, so `worth` covers every won deal, not just
the first page of them.

## Change a model, keep its records

Now guess again: you take `'lost'` out of `stage`, but one old deal still says `lost`. What does
`Deal.list()` do?

It fails with `InvalidRecord`, which names `Deal` and `stage`. It never leaves the deal out
silently. Fix the row, and it is back. The row is the only copy of a record, so an update, a
delete or a win reads what you fixed.

You still change the tables yourself: migrations are not built yet.

## Let an agent use it

```ts
const Tools = mcp('Crm', [expose(Deal, ['list', 'win'])])
```

An AI agent connected to this server has two tools, `ListDeal` and `WinDeal`, and
no others. Each call needs the same grant and meets the same rules as Ana's. A
refusal gives the agent a reason, and often what to do next.

## Open it in a browser

```ts
const Api = api('Crm', [expose(Deal, ['create', 'list', 'win'])])
```

A page calls the same operations over HTTP, as `POST /WinDeal`. `pnpm crm` starts a
small CRM you can click. Win a deal as Ana, then log in as Ben: he has no Win button, and
the server would refuse him anyway. Sign up yourself, and you get your own empty workspace.

Its pages draw themselves from the model. Add a field to `Deal`, and it is in the list, the
record and the form. The first state of a model also gives it a board and a chart. Every date
gives it a chart, and its first date a calendar. Say once what a deal is worth, and the board and
the charts add it up. The [components](examples/crm/README.md) are
files you own and change.

`pnpm organisation` starts another app on the same components: units in units, five levels deep.
Each page covers a whole branch, and a unit follows the settings of the one above it until it
[sets its own](examples/organisation/README.md).

The page itself calls them as typed functions, with nothing generated:

```ts
const crm = client<typeof Api>('/api')
await crm.WinDeal({ id: deal.id, revision: deal.revision })
```

## Let people log in

```ts
const Auth = auth({
  database, secret, address,
  roles: { owner: ['ListDeal', 'CreateDeal', 'WinDeal'], member: ['ListDeal', 'CreateDeal'] },
})
```

Whoever signs up owns a new workspace, and sees only the deals in it. A role is the list
of operations it may run, so Ben, a member, can't win a deal.

A role can also hold in one branch of a tree. Greta sees and changes Berlin and all below it, and
for her [there is nothing else](packages/auth/README.md#a-role-in-one-branch):

```ts
await Auth.addMember({ personId, workspaceId, role: 'manager', within: berlin.id })
```

An owner can also give and take back roles [from a page](packages/auth/README.md#let-an-owner-give-roles). Run
`pnpm organisation` to try one.

## What works today

This is early. You can't build a whole app with it yet, nothing is published to
npm, and names may change.

| | |
| --- | --- |
| **Works** | Models, actions, access checks, links between models, loading related records, filters, text search, sorting and pages, counts and sums, deleting records and bringing them back, on SQLite and Cloudflare D1. An HTTP API with a typed client, React hooks for it, and pages drawn from the model: lists, a board, a calendar, charts and settings. Sign-up, log in, workspaces and roles, also for one branch only and given from a page, on SQLite. AI agents over MCP on the same machine. |
| **Not yet** | Migrations, the `ta` command line, running on Cloudflare Workers, password reset, invitations, emails, scheduled jobs, files, billing. |

D1 is tested with a local emulator, not yet on Cloudflare itself.

## Try it

You need Node 24 or newer and pnpm.

```sh
pnpm install
pnpm crm
```

Open the address it prints: there is nothing to build. Read
[examples/crm/crm.ts](examples/crm/crm.ts) beside it, the whole app behind the pages. For one that an AI agent can run, read
[example/crm.ts](packages/interop/example/crm.ts).

## Find your way

| Where | What |
| --- | --- |
| [packages/db](packages/db/README.md) | Models: fields, actions, links, filters, deleting and restoring, and `inspect`. Start here. |
| [packages/interop](packages/interop/README.md) | Running your app's operations over HTTP, from a typed client and from AI agents. |
| [packages/auth](packages/auth/README.md) | Sign-up, log in, log out, workspaces, and who has which role. |
| [packages/react](packages/react/README.md) | Calling operations and showing lists in your own React components. |
| [packages/core](packages/core/README.md) | Access and errors, which every package shares. |
| [examples/crm](examples/crm/README.md) | A whole CRM with its pages, and how to change them. |
| [examples/organisation](examples/organisation/README.md) | A company with regions, branches and teams, and settings that follow the level above. |
| [examples/page](examples/page/README.md) | The components both examples use, to copy into your app. |
| [SPEC.md](SPEC.md) | Where this is going. Much of it is not built yet. |
| [TODO.md](TODO.md) | Which decisions are made and which are open. |

**Changing the code?** `core` imports no other ta-sdk package. `db`, `interop`
and `auth` import only `core`, and `react` imports only `interop`. [layers.json](layers.json) lists which files may import
which, lowest first. Run `pnpm typecheck` and `pnpm test` before you push. A change
is done when someone who read only its README and types can predict what it does.
