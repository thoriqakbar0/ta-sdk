# ta-sdk

ta-sdk is a small TypeScript SDK for building SaaS apps with Alchemy. The app owns its Alchemy Domain model, public API, jobs and infrastructure. Import the SaaS decisions and session middleware you want to reuse.

Give a coding agent a feature request and a fresh checkout. It should be able to discover how the app works, make the change, exercise it as a user, and show you evidence you can reproduce.

Read the [product spec](SPEC.md) for the SDK, batteries, default Admin console and verification requirements. The [scoped battery design](docs/planning/batteries.md) describes how packages will generate editable models and rules. The [planning docs](docs/planning/README.md) distinguish working examples from proposals and experiments.

This private TypeScript workspace includes an experimental [Alchemy Domain example](examples/inbox/README.md), an [Effect Worker adapter](examples/effect-contacts/README.md), a [local app-building skill](skills/ta-sdk/SKILL.md), [`ta-sdk/testing`](TESTING.md) and a [six-app verification harness](benchmarks/README.md). The dedicated UI kit and deployment helpers are still design goals.

## Use the CLI

The commands below work in this checkout. The [CLI spec](docs/planning/cli.md) also covers planned commands and [Markdown benchmark reports](docs/planning/benchmark-report.md).

From this checkout, use `node bin/ta.mjs` or `npm run -s ta --`. The package binary is named `ta`. Run `ta list` to see commands or `ta help make:flag` for a single command.

```sh
node bin/ta.mjs list
node bin/ta.mjs flag:check new-inbox --workspace acme --file examples/flags/flags.json --json
node bin/ta.mjs dst:run examples/flags/rollout.ts --seed 42
node bin/ta.mjs test flags
```

[Feature flags](examples/flags/README.md) are the first standalone SaaS battery. Create a workspace or user flag with `ta make:flag`, inspect a decision, preview edits and replay a rollout. Rules live in the app's version-controlled JSON file and take effect on reload or rebuild.

| Command | Scope |
| --- | --- |
| `ta make:app team-inbox`, `ta test:app team-inbox`, `ta dev team-inbox` | Generate, test and launch a local app using the existing skill template |
| `ta make:dst onboarding`, `ta dst:run simulations/onboarding.ts --seed 42` | Generate and run a trusted deterministic scenario with an explicit clock and seeded random source |
| `ta check`, `ta test flags`, `ta test` | Type-check, run a named suite or run the flags, inbox, Effect, harness and native benchmark suites |
| `ta inspect --app crm --json`, `ta verify --app crm --json` | Inspect or verify a native benchmark fixture |

## Change one rule

In an Alchemy aggregate's `decide` block, `AddMember: addMember` lets only the owner add members. The [inbox workspace](examples/inbox/workspace.ts) lets teammates add members on the team plan.

```ts
import { addMemberIf } from 'ta-sdk'

// Inside Workspace.decide
AddMember: (workspace, command) =>
  addMemberIf(workspace, command, ({ role }) => role === 'owner' || workspace.plan === 'team'),
```

Both decisions require an existing workspace member and enforce the seat limit. [The app](examples/inbox/app.ts) explicitly selects the public commands and [welcome job](examples/inbox/jobs/welcome.ts). Run `npm run test:inbox` to race two signed-in users for the last seat. The model runs in memory with real Better Auth sessions, simulated subscription changes and a local delivery recorder.

## Build a tenant-aware app

With Node 26, the locked dependencies and Playwright Chromium installed, try the reference app from the repository root.

```sh
npm run typecheck
npm run test:effect
node examples/effect-contacts/dev.mjs
```

The local launcher prints a loopback URL. Register a test account, add a contact and try the same email twice. Press Enter to discard the temporary database. [The example](examples/effect-contacts/README.md) traces one request through Effect HttpApi, a Better Auth session, a workspace permission and Drizzle on D1. Alchemy owns the resource declarations.

With the local skill installed, try asking an agent to **use $ta-sdk to build a team inbox where viewers can read conversations and only editors can reply, then verify both roles**. To start directly, run `node skills/ta-sdk/scripts/new-app.mjs team-inbox`. It copies the tested contacts example into a new `examples/team-inbox` directory and prints the app-specific commands. Adapt the domain and tests from there. Existing directories are preserved.

## Run the baseline

Use Node.js 26 and npm from the repository root.

```sh
npm ci
npx playwright install chromium
npm run -s bench -- inspect --json
npm run -s bench -- verify --app organizations --json
npm test
```

Start with the organization example. It switches from an admin-only invitation policy to one that lets managers invite members, while two organizations, live sessions and a pending invitation stay in place. Follow the [policy](benchmarks/native/organizations/policy.ts) into the [form](benchmarks/native/organizations/app.ts), [server check](benchmarks/native/organizations/auth.ts) and [end-to-end test](benchmarks/tests/organizations.spec.mjs).

`npm test` also runs CRM, booking, billing, metered AI and background jobs. Each case runs on an isolated local Worker with Better Auth, D1 and SQL migrations. The harness evaluates the [Alchemy resource declarations](benchmarks/native/alchemy.run.ts) offline, then drives the Worker with Chromium and HTTP requests. It needs no cloud credentials. Email, payments, inference and the delivery destination are simulated locally.

Open the printed `report.html` for an expandable chart or use `summary.json` in a script. The [findings](benchmarks/FINDINGS.md) explain what the builders had to do themselves and which failures the checks caught.

The [first CRM experiment](experiments/dx-01/README.md) compares native Alchemy, Convex and a frozen ta-sdk prototype. A [second experiment](experiments/dx-02/README.md) tests the Effect adapter with five fresh builders, follow-up changes and clean-install replays. Both studies are separate from the 24 native verification scenarios.

## The Convex idea to borrow

Keep the data model, backend functions, and infrastructure together in version control. An agent should be able to understand what exists, propose a change in one diff, and verify it from a fresh checkout.

For example, adding an invitation expiry date should mean editing the Drizzle schema, reviewing the migration, updating the typed server operation and invitation UI, and testing an expired invite. Alchemy applies the migration to the database declared in the stack. No dashboard setup should be needed to reproduce the change.

## Keep the wrapper thin

Expose ordinary Alchemy resources and bindings. Add a helper when it removes repeated wiring across libraries. Let apps use Alchemy directly wherever they need custom behavior. Keep deployment, state, and resource lifecycles in Alchemy.

Use the Alchemy stack as the source of truth for resources, bindings, and deployment stages. Agents should be able to follow a feature from its UI component to its server operation to the exact resource it uses. Keep those references in TypeScript so changing a plan or database doesn't require syncing a separate ta-sdk manifest.

| Area | Design |
| --- | --- |
| UI | Build a dedicated `ui-sdk` on shadcn/ui. Provide editable SaaS components such as an organization switcher, invitation dialog, and plan picker. Include accessible controls, loading, empty, error, and permission states, and a browser scenario for each flow. |
| Auth | Use Better Auth for sessions, organizations, invitations, and roles. Keep app-specific permission checks in server operations. |
| Data | Define tables and typed queries with Drizzle. Start with [Alchemy-managed D1](https://alchemy.run/providers/cloudflare/d1/database) on Cloudflare. Alchemy provisions the database, applies Drizzle migrations, and binds it to the app. |
| Billing | Declare products, prices, and webhook endpoints in Alchemy. Use runtime bindings for checkout and customer operations. [Alchemy's Stripe integration](https://alchemy.run/stripe) is one concrete example. The app decides which features a subscription unlocks. |
| Verification | Use Playwright end to end. Exercise the real UI, server, auth, and persistence together. Report which external services ran locally, in a sandbox, or live. |

For example, declare a Pro price once in Alchemy. The plan picker sends a stable plan name. The server resolves the bound price for the current stage and starts checkout. A browser test in a billing sandbox verifies that the customer gets access after payment and keeps it after signing in again.

Use this pattern for email, storage, queues, and future cloud targets. Start with the resources and bindings Alchemy provides. Add app-level behavior, UI, and repeatable checks in ta-sdk.

## What verification means

> Let organization admins invite teammates. Members can see the team but can't send invites.

An agent should be able to find the existing Better Auth configuration, organization roles, team screen, and tests without guessing which files are authoritative. It should use Better Auth's invitation flow, add the UI, and enforce the permission on the server.

Then it should be able to prove the feature works from a clean local environment.

1. Sign in as an admin through the app. Invite a teammate and open the invitation from a local test inbox.
2. Accept as the teammate. Reload the admin's team screen and verify the new membership persists.
3. Sign in as a member. Check that the invite control is absent, then call the same server operation directly. Verify denial, no new invitation, and no email.
4. Check a second organization. Its team list and membership must be unchanged.

The developer should be able to rerun the same scenario locally or in CI. If the local inbox captured the email, the report should say so. Delivery through a live email provider is a separate check.

## The agent interface

These commands work from the repository root. Add `--help` for options. Use `npm run -s` with `--json` to keep stdout machine-readable.

| Command | What the agent learns or does |
| --- | --- |
| `npm run -s bench -- inspect --app jobs --json` | Locate the brief, implementation and tests. See the actual Worker, migration directory, D1 binding, queue, consumer and config names. |
| `npm run -s bench -- verify --app jobs --json` | Run the checks and return the source hash, environment, outcomes, timings and rerun command. |
| `npm run bench -- verify --repeat 3` | Run every scenario three times against the same code with fresh data. |
| `npm run test:harness` | Check the runner, sandbox, report, permission helper and agreement between Drizzle tables and migrated D1. |
| `node benchmarks/controls.mjs` | Verify the original apps and then check that six deliberate regressions are detected in a temporary copy. |

Use Alchemy directly for development, infrastructure previews, and deployment. Keep local E2E runs isolated from [alchemy dev](https://alchemy.run/cli/dev), which can deploy cloud resources even when the Worker runs locally.

For a new app, import `startSandbox` from `ta-sdk/testing` to run your Worker, migrations and local providers. [Run the example](TESTING.md) to try an authenticated request. Application rules such as permissions, quotas and billing events stay in the app.
