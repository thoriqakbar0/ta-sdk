# @ta-sdk/auth

People sign up, log in and log out, and every operation knows who is calling. It is
built on [Better Auth](https://better-auth.com), and works without the rest of a CRM.

Not published, and still experimental: names and signatures may change.

```ts
import { auth } from '@ta-sdk/auth'

export const Auth = auth({
  database, // a D1 binding, or `DatabaseSync` from node:sqlite
  secret, // at least 32 random characters, from your settings
  address: 'https://crm.example',
  roles: {
    owner: ['ListDeal', 'CreateDeal', 'WinDeal'],
    member: ['ListDeal', 'CreateDeal'],
  },
})

export const App = models('Crm', [Deal]).pipe(Layer.provide(Auth.evidence), /* … */)
```

Now guess: Zoe signs up. What does she see, and may she win a deal?

She gets a workspace of her own, "Zoe's workspace", and is its `owner`. She sees no
deals, because `Auth.evidence` makes her workspace the scope of every call. She may
win the deals she adds. Ben, a `member` of Ana's workspace, sees Ana's deals and gets
`AccessDenied` when he tries to win one.

To click through it, run `pnpm crm` from the root of this repository.

## A role in one branch

A role can hold at one record of a tree and everything below it, such as one office of a company:

```ts
// roles: { owner: everything, manager: ['ListUnit', 'ListProject', 'UpdateProject'] }
await Auth.addMember({ personId: greta.id, workspaceId: aster.id, role: 'manager', within: berlin.id })
await Auth.removeMember({ personId: greta.id, workspaceId: aster.id, within: berlin.id })
```

After the first line Greta sees and changes the projects of Berlin, and for her there are no others. The model says which link
decides that, with [`.access({ within: 'unit' })`](../db/README.md#work-in-one-branch). After the second line she may
do nothing there. Both count from her next call on, also for a list she is paging through. Somebody new in the
workspace enters it at their next log in.

| You call | What changes |
| --- | --- |
| `addMember` with `within` | Her role in that branch. Her other roles stay. Somebody new becomes a member with only this role |
| `addMember` without it | Her role in the whole workspace. Her roles in a branch stay |
| `removeMember` with `within` | She loses her role in that branch. She stays a member, even when it was her only role |
| `removeMember` without it | She leaves the workspace and loses every role in it |

- **One role for each place.** A second call for the same place changes the role. Two branches are two roles, and a right in
  one is none in the other.
- **To turn a member into a manager of only Berlin**, call `removeMember` without `within` first. With `addMember` alone, Ben
  keeps his role for the whole workspace, and sees all he saw before.
- **`within` that is there but empty is an error**, such as `within: berlin?.id` when nobody found Berlin. It would
  otherwise mean the whole workspace.
- **An ID is not looked up**, because this package knows no models. An unknown ID, or one of another workspace, gives
  a role that covers nothing.
- **Keep foreign keys on.** SQLite in `node:sqlite` and D1 have them on by default. Without them, a role in a branch can outlive
  a membership that `Auth.native` ended, or that ended while the role was given, and it comes back with the next one.
- **Nothing protects the last owner.** `removeMember` takes out anybody, so check that yourself.

`WhoAmI` and `LogIn` tell a page about it:

```ts
me.role // undefined, because Greta has no role for the whole workspace
me.grants // []
me.branches // [{ role: 'manager', within: 'unit_…', grants: ['ListUnit', 'ListProject', 'UpdateProject'] }]
```

## The four operations

Send every request under `/api/auth/` to `Auth.fetch`, a web standard
`(request: Request) => Promise<Response>`. A page then calls it with the
[typed client](../interop/README.md#typed-client):

```ts
const account = client<typeof Auth>('/api/auth')

const me = await account.LogIn({ email, password })
me.workspace.name // "Ana's workspace"
me.grants // ['ListDeal', 'CreateDeal', 'WinDeal']
```

| Operation | Takes | Gives | Refuses with |
| --- | --- | --- | --- |
| `SignUp` | `name`, `email`, `password` | who you are now | `EmailTaken`, `AccessDenied`, `TooManyTries` |
| `LogIn` | `email`, `password` | who you are now | `WrongEmailOrPassword`, `AccessDenied`, `TooManyTries` |
| `LogOut` | nothing | `{ loggedOut: true }`, also when nobody was logged in | `AccessDenied`, `TooManyTries` |
| `WhoAmI` | nothing | the same as `LogIn` | `NotLoggedIn` |

Input that does not fit gets `InvalidInput`, with a line in `detail` for each field. A
password has 8 to 128 characters. A body above 16 KiB gets `BodyTooLarge`. Nothing else of Better Auth can be reached from
outside. Its own object is `Auth.native`, for your server's code.

## What to expect

- **The cookie.** The session is in a cookie that scripts on the page cannot read. The
  page keeps no token. It travels only over HTTPS, except when `address` is `http://` or
  lists only this machine, such as `localhost:*`.
- **Asked every time.** The session, the membership and the role are read from the
  database on every call. After a log out, a copied cookie is worth nothing. If the
  session cannot be ended, `LogOut` fails and does not say you are out. A changed role
  counts from the next call, also for people who are logged in.
- **When it ends.** 24 hours after log in, or after about an hour without a call. A page that
  asks for news by itself counts as calling, so it keeps the session alive until those
  24 hours are over.
- **Roles.** `role` and `grants` are about the whole workspace, and `branches` about [one branch each](#a-role-in-one-branch). A role is a list of grants, named like the operations. TypeScript does not
  check those names: a misspelled grant allows nothing. Neither does a role that is not
  in `roles`.
- **More people.** `Auth.addMember({ personId, workspaceId, role })` adds somebody to a
  workspace, or changes their role. `Auth.removeMember({ personId, workspaceId })` takes them out. A misspelled
  role does not compile. Neither checks a grant, so call them only from code you trust.
- **More workspaces.** Log in opens the workspace the person joined last. They cannot
  switch to another one yet. Somebody removed from the workspace they have open gets
  `NotLoggedIn` from the next call on. If it was their only one, the next log in makes them a new one. Add them
  again before their session ends, and it works again, with only the new role.
- **Other sites.** `SignUp`, `LogIn` and `LogOut` answer only a page at `address`.
  Another site gets `AccessDenied`. A program that sends cookies has to send `Origin` too.
- **Known emails.** `LogIn` does not tell whether an email is known. `SignUp` does,
  through `EmailTaken`.
- **Many tries.** Better Auth limits tries only when `NODE_ENV` is `production`, and
  counts them in the memory of one process. It counts by the caller's address, from the
  `X-Forwarded-For` header. When it finds none, everybody shares one count, so a few
  wrong passwords can make others wait. Set a limit in front of the app as well.
- **Tables.** `Auth.createTables()` creates the ones that are missing, for local use
  until migrations exist. A database made before roles in one branch needs it once more: it gets the table
  `branchRole` and keeps its people. Until then every log in and every call fails, because all of them read that table.

## Not built yet

Checking that an email is real, resetting a forgotten password, invitations, switching
workspaces, passkeys, and signing in with Google and others. It has run on Node with
SQLite, and its roles on a local Cloudflare D1. It has not run on Cloudflare itself.
