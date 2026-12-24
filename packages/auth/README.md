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
- **Roles.** A role is a list of grants, named like the operations. TypeScript does not
  check those names: a misspelled grant allows nothing. Neither does a role that is not
  in `roles`.
- **More people.** `Auth.addMember({ personId, workspaceId, role })` adds somebody to a
  workspace, or changes their role. A misspelled role does not compile. It checks no
  grant itself, so call it only from code you trust.
- **More workspaces.** Log in opens the workspace the person joined last. They cannot
  switch to another one yet. Somebody removed from the workspace they have open is logged
  out at the next call. If it was their only one, the next log in makes them a new one.
- **Other sites.** `SignUp`, `LogIn` and `LogOut` answer only a page at `address`.
  Another site gets `AccessDenied`. A program that sends cookies has to send `Origin` too.
- **Known emails.** `LogIn` does not tell whether an email is known. `SignUp` does,
  through `EmailTaken`.
- **Many tries.** Better Auth limits tries only when `NODE_ENV` is `production`, and
  counts them in the memory of one process. It counts by the caller's address, from the
  `X-Forwarded-For` header. When it finds none, everybody shares one count, so a few
  wrong passwords can make others wait. Set a limit in front of the app as well.
- **Tables.** `Auth.createTables()` creates the ones that are missing, for local use
  until migrations exist.

## Not built yet

Checking that an email is real, resetting a forgotten password, invitations, switching
workspaces, passkeys, and signing in with Google and others. It has run on Node with
SQLite, not yet on Cloudflare D1.
