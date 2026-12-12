# Inbox membership example

This example covers one part of a team inbox. A signed-in member tries to add another user to a workspace with a limited number of seats.

Run from the repository root with Node 26 and the locked dependencies installed.

```sh
npm run typecheck
npm run test:inbox
```

[app.ts](app.ts) registers the workspace and welcome policy in Alchemy Domain. The member API exposes only `AddMember`. [workspace.ts](workspace.ts) selects the admission rule. [billing.ts](billing.ts) applies newer subscription versions and records the seat allowance. [jobs/welcome.ts](jobs/welcome.ts) reacts to a committed addition and passes a stable delivery ID to the mail adapter.

The [SDK decision](../../src/members.ts) counts the owner as one seat. Use `AddMember: addMember` for owner-only admission. The example uses `addMemberIf` to let existing teammates add members on the team plan. Both paths check membership and remaining seats.

[Stories](workspace.test.ts) cover the defaults, customization, replay and downgrade. [The session test](session.test.ts) uses actual Better Auth cookies, SQLite, an in-memory Alchemy host and a delivery recorder. [Type checks](contract.types.ts) guard the client and service boundaries.

The test supplies trusted subscription commands directly. It does not process payments, send real email or deploy a Worker. For the proposed full-stack CRM, see the [planning docs](../../docs/planning/README.md).
