# Admin for every ta-sdk app

[Planning index](README.md) · [Feature flags](feature-flags.md)

**[Product requirement](../../SPEC.md#admin-is-included-by-default) · Planned.** Include `@ta-sdk/admin` in the default app template. Each battery contributes a panel through a small plugin interface. Apps can omit Admin, replace a panel or add their own. A battery must work in a headless app too.

## Start with a support question

A customer says “I can see the new inbox in my personal workspace but my team can't.” An operator should be able to find that user, switch between their workspaces, and see the exact reason for each decision. The same screen should distinguish a missing permission, an unpaid entitlement, a rollout exclusion and an outdated client. If a source is missing, show which evidence is unavailable.

This is why **Users** should be a shared page. Flags, billing, auth and jobs can all answer questions about one user without each building a separate user directory.

## Required defaults

| Environment | Proposed behavior |
| --- | --- |
| Local development | `ta dev` prints the app and Admin URLs. Bind Admin to loopback with an authenticated local session. Use local data by default. |
| Tests and CI | Load the same queries and commands without a dashboard. Launch the UI for browser checks. |
| Shared previews | Require an explicit mount and operator identity. Isolate each stage's data. |
| Production | Include the integration in the template. Mount no routes until the app explicitly configures operator access. Start with read access and grant changes separately. |

Workspace owners manage their own organization through product settings. Operating the whole SaaS requires a separate grant. A workspace role must never imply platform access. Keep operator access independent of the feature flags it manages.

## What the console contains

| Page | What an operator can learn |
| --- | --- |
| Overview | Which environment is open, who is active, what changed and which integrations are unhealthy |
| Users | Memberships, recent activity, evaluated flags and linked support evidence for one user in a selected workspace |
| Workspaces | Members, entitlements, usage, limits and pending jobs |
| Feature flags | Current rules, rollout history, overrides, observed exposure and a decision inspector |
| Billing | Provider status, entitlement changes, usage reconciliation and failed events |
| Jobs and workflows | Attempts, checkpoints, delivery failures and authorized replay |
| Audit | Who changed what, when, in which stage, why and with what outcome |

Only show capabilities registered by the app. When installed, `@ta-sdk/analytics` supplies common event definitions, time windows and aggregation. Each battery defines the meaning of its own metrics. The dashboard can show a useful user page before an analytics store exists.

## What belongs where

- **Admin** owns navigation, search, stage and workspace selection, operator checks, redaction, confirmations and audit display.
- **A battery** supplies typed read models, permitted commands, detail panels and optional event definitions. It validates inputs and enforces the application’s configured rules.
- **The application** chooses which panels to register, who can operate them and which fields can leave the server. The [battery generator](batteries.md#cli-lifecycle) writes ordinary imports into an editable `admin.ts` when Admin is installed. Preserve customized panels on update and check references before removal.
- **Alchemy** owns deployment, storage and bindings. A new panel should not silently provision infrastructure or expose raw database access.

For example, a future template could generate this explicit registration.

```ts
// admin.ts — proposed
import { users } from '~/auth'
import { flags } from '~/flags'

export const panels = [users.admin(), flags.admin()]
```

A battery can contribute both a page and a section on another page. Flags contributes a rollout editor and a read-only explanation under Users. Nothing becomes public merely because a module was imported. Reject duplicate panel IDs and undeclared permissions during checks.

Generate each eligible panel reference once from the installed battery. Use the operation's permitted result fields as an upper bound and apply operator redaction. Adding a model, a column or a new store never creates a raw table browser. A custom panel uses the same command and revision checks. After a database move, verify operator grants, the audit sequence and tenant filtering before enabling writes.

## One operation, three interfaces

A rollout change from the UI, CLI or SDK should invoke the same authorized command. Show the stage, affected scope, old value and proposed value. Use a revision check to prevent stale edits. Persist the audit record with the change. A rollback creates a new revision.

Proposed CLI equivalents include `ta admin`, `ta user:show USER --workspace TEAM`, `ta flag:analytics NAME --workspace TEAM` and `ta flag:history NAME`. Every noninteractive operation should support structured output. Agents get the same permissions as their operator credentials.

## First implementation to try

1. Generate a read-only Flags page from the current JSON rules. Use the existing evaluator for explanations and show the source file and reload requirement.
2. Add a Users detail panel that accepts a verified user and workspace selection. Distinguish a current explanation from a recorded past decision.
3. Add local edits through the same validated writes as the CLI. Check stale edits, rejected requests and unchanged files after denial.
4. Add recorded exposures and usage, then try Billing as the second contributor before stabilizing a general plugin API.

Prove that switching users or workspaces clears old data, unauthorized deep links and direct requests fail, simulations leave analytics unchanged, and removing Admin leaves normal application behavior intact.

**Open decisions.** Should production operators use a separate host or an explicitly mounted route? Should analytics use an app-owned event store or an adapter to a provider? Which data may support staff see by default? Decide these before enabling production administration.
