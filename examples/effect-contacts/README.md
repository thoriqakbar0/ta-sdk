# Build a tenant-aware Worker with Effect

This example ties a browser action to an Effect HttpApi endpoint, a Better Auth session and a Drizzle operation on D1. [Alchemy](alchemy.run.ts) declares the Worker, migration directory, database binding and configuration.

From the repository root, use Node 26 and install the locked dependencies and browser once.

```sh
npm ci
npx playwright install chromium
npm run typecheck
npm run test:effect
node examples/effect-contacts/dev.mjs
```

Open the printed loopback URL, register a synthetic account and add a contact. Adding the same email in a different case shows **Duplicate contact**. Reload to check persistence. The interactive server uses disposable D1. Press Enter to close it and discard the data.

The [ta-sdk skill](../../skills/ta-sdk/SKILL.md) can start an app with this setup. Run `node skills/ta-sdk/scripts/new-app.mjs team-inbox` for a new directory with its own Alchemy stack name. This command copies the contacts implementation and its tests. The requested business logic still needs to be implemented.

## Follow a contact write

1. [The page](page.ts) obtains the current user's ID from `GET /api/me`. The default workspace is that user's personal workspace. A URL such as `/?workspace=<owner-id>` selects a shared workspace.
2. [The HTTP contract](api.ts) declares `POST /api/workspaces/:workspace/contacts` with a concrete name and email payload. Invalid input fails decoding. Expected operation errors have public response schemas.
3. [The adapter](../../src/effect.ts) handles Better Auth and injects `Actor` and `Database` per request. The app creates its own group of handlers and mounts it with `createApp`. Additional services can be supplied with `withBindings`.
4. [The Worker](worker.ts) resolves membership from the authenticated actor and the requested workspace on every operation. The owner's user ID doubles as the workspace ID. Editors and viewers are stored in `workspace_members`. The tests seed these memberships directly. The example does not include invitation management.
5. `tenantScope` supplies the verified `Tenant`. The operation calls `authorize('contacts:add')` and uses the returned ID in its Drizzle insert. **Every tenant-owned read and write still needs an explicit workspace predicate or value.** The adapter does not add SQL filters.
6. [The database](migrations/0001_workspace.sql) enforces a compound key on workspace and normalized email. The app trims and lowercases the address, then inserts with conflict handling. A second session can race the first without overwriting its row. A different workspace can use the same email.

| Outcome | HTTP response |
| --- | --- |
| Missing session for an app request | 401 |
| Invalid contact payload | 400 |
| No membership or insufficient permission | 403 with `Forbidden` |
| Contact already exists in this workspace | 409 with `DuplicateContact` |
| Database failure | 500 with `DatabaseError` |

## What the tests prove

[Browser and HTTP tests](app.test.mjs) cover registration, returning sessions, separate users, a private and shared list, viewer denial, promotion and revocation, concurrent inserts, reloads and redacted database errors. [Type checks](contract.types.ts) make sure a handler that still needs a Tenant cannot be mounted as a plain authenticated route. [The stack test](stack.test.mjs) evaluates Alchemy with test configuration and checks the binding and paths against the tested files.

The launcher uses a generated secret and the loopback request origin. A deployed stack must supply its canonical `ORIGIN` and a private `AUTH_SECRET`. These checks run locally. They do not provision cloud resources, configure a domain, or evaluate live identity providers.
