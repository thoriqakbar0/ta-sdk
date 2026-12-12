---
name: ta-sdk
description: Build, change, debug and verify SaaS apps in a ta-sdk checkout. Use for ta-sdk/effect Workers, tenant-scoped features, Better Auth, Drizzle D1 migrations, Alchemy bindings, ta-sdk/testing and the local SaaS benchmark. Includes a tested app starter and browser and HTTP checks.
---

# ta-sdk

Work from the repository root. Identify the user action, the workspace whose data should change, a permitted actor, a denied actor and what must survive an upgrade. Turn those into checks before changing the feature.

## Find the right starting point

- Confirm `package.json` exports `ta-sdk/effect` and `ta-sdk/testing` via the `./effect` and `./testing` subpaths. This is a private source workspace. Use Node 26, the lockfile and the repository instructions. For missing dependencies use `npm ci` and `npx playwright install chromium`.
- **Existing app** — Follow its entry point, tests and stack. For a native benchmark run `npm run -s bench -- inspect --app crm --json`, substituting `booking`, `organizations`, `billing`, `ai` or `jobs` as appropriate. Use the returned paths. Keep the app's existing API and libraries when implementing a focused change.
- **New Effect app** — Read `examples/effect-contacts/api.ts`, `worker.ts` and `app.test.mjs` together. Run `node skills/ta-sdk/scripts/new-app.mjs team-inbox` with a fresh lowercase slug. If the checkout lacks the script, use the copy beside this skill in `scripts/`. It exclusively creates `examples/<slug>` from the contacts example and prints its commands. Run the printed checks once. Adapt the schema, domain operations, UI and tests to the request. Remove sample behavior only after the requested paths have coverage.
- **Experiment** — Use `python3 -B experiments/dx-02/tools/results.py` for offline evidence verification. Keep frozen submissions, SDK snapshots and scores out of application code. The research checkout simulator and its Billing service are experiment fixtures.

## Build one complete user action

1. Trace `alchemy.run.ts` to the Worker and D1 migrations. Declare resources in Alchemy. Keep secret config redacted and use synthetic local bindings. For additional services use `withBindings` with an Effect Context. Keep provider values server-side.
2. Define the Drizzle table and matching SQL. Scope foreign keys, uniqueness, reads, updates and deletes to the workspace. Normalize identifiers before writes. Enforce concurrent uniqueness in the database. Add a new ordered migration for existing installs and exercise it against old rows.
3. Define a named Effect HttpApi endpoint for each operation. Give params, payload, success and expected errors concrete schemas. Preserve literal route names. Avoid an action switch with optional fields, `Schema.Unknown` successes and `any` casts. Read the installed Effect guide before writing Effect code.
4. In `createApp`, mount `HttpApiBuilder.layer(api).pipe(Layer.provide(handlers))`. Implement operations with `Effect.fn` or `Effect.gen`. Use `query(db => ...)` for Drizzle promises and declare `DatabaseError` on those endpoints. Run effects at the application boundary.
5. Take the actor from Better Auth through `Actor`. Use `tenantScope(lookup)` with a server-side membership lookup for the requested workspace and current actor. Wrap the operation with `scope(params.workspace, operation())`. Inside it use `yield* authorize('contacts:add')` and put the returned `tenant.id` in every data predicate or inserted row. Replace the permission with the application's own name. The helper provides context and permissions. It never adds SQL predicates. Reject forged roles and recheck revocation with an existing session.
6. Connect accessible controls, empty states and errors to real endpoints. Hide unavailable actions based on server permissions. Test a direct request even when the UI hides the button.

## Prove the result

- Run `npm run typecheck`. For the reference app run `npm run test:effect`. For a generated app run `node --test examples/<slug>/*.test.mjs` and use `node examples/<slug>/dev.mjs` for an interactive session. Stop it when done. Its D1 data is temporary.
- For native examples run `npm run -s bench -- verify --app <name> --json`. Check the exit code, `passed`, `problems` and individual results. Use `npm run test:harness` for runner changes and `npm test` for all native scenarios. These commands cover separate suites.
- Use `startSandbox` from `ta-sdk/testing` as in `TESTING.md`. Sign in with real browser cookies. Run one allowed write and the denied equivalent via `sessionPost` with the same Origin. Verify both workspaces after reload, including unchanged data and absent side effects. For duplicate handling, race two sessions. For upgrades, explicitly apply new SQL to seeded D1. Sandbox reload alone only swaps code.
- Report exact commands, observed outcomes, evidence paths and untested boundaries. Distinguish checks against local fixtures from live services. Local tests need no cloud deployment.
