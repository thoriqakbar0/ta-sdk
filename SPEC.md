# ta-sdk product specification

**Working spec · December 2026.** This document defines the product target. The [implementation inventory](https://github.com/thoriqakbar0/ta-sdk/blob/64d14ae7d4a9b7945f35d85ea1027d42c7a001f5/docs/planning/README.md#what-works-today) distinguishes working code from design sketches.

## Product

ta-sdk is a TypeScript SDK and verification harness for building SaaS apps on Alchemy. A developer or coding agent should be able to start from a clean checkout, trace a user action to its data and infrastructure, change one business rule, and prove the change without losing existing customer data.

The reference product is a [multi-tenant CRM](https://github.com/thoriqakbar0/ta-sdk/blob/64d14ae7d4a9b7945f35d85ea1027d42c7a001f5/docs/planning/crm.md). It exercises contacts, deals, permissions, paid limits, live updates, imports and scheduled follow-ups. Validate reusable patterns against a second product before making them core conventions.

## Convention over configuration

**Generate the wiring. Declare the business decision once.** A new app starts locally with Better Auth, personal ownership, portable records, React, authenticated local Admin, fixtures and a smoke test. The starter writes editable TypeScript. `ta add` extends it without changing existing ownership, grants or data. Use `ta inspect` to trace a default to its source and `ta verify` to check an override.

Start with one model file and a page. No controller, global store or UI framework is mandatory. A generator can prepare imports, tests and registration. Only explicitly selected operations enter the public API. Never infer an operator grant, price, analytics consent, external side effect or production target from a filename. The [convention audit](https://github.com/thoriqakbar0/ta-sdk/blob/64d14ae7d4a9b7945f35d85ea1027d42c7a001f5/docs/planning/conventions.md) lists defaults, overrides and rejection criteria across the stack.

### Laravel-style conveniences

A page calls `useQuery(Contact.list)` or `useAction(Contact.create)` directly. No controller is required or generated, even with `--all`. A custom operation is a named TypeScript export. The app can extract shared functions without registering another layer.

- Start with [validation, relationships and scoped reads](https://github.com/thoriqakbar0/ta-sdk/blob/64d14ae7d4a9b7945f35d85ea1027d42c7a001f5/docs/planning/database.md#validation-and-relationships). Bind a [policy](https://github.com/thoriqakbar0/ta-sdk/blob/64d14ae7d4a9b7945f35d85ea1027d42c7a001f5/docs/planning/crm.md#contact-policy) once when operations share a permission map.
- Generate [editable files](https://github.com/thoriqakbar0/ta-sdk/blob/64d14ae7d4a9b7945f35d85ea1027d42c7a001f5/docs/planning/cli.md#generators-and-tinker), seed a scenario and inspect it with local Tinker. Use [factories, assertions and isolated fakes](https://github.com/thoriqakbar0/ta-sdk/blob/64d14ae7d4a9b7945f35d85ea1027d42c7a001f5/docs/planning/verification.md#factories-and-fakes) to reproduce a failure.
- [Dispatch a job, declare a schedule or notify a user](https://github.com/thoriqakbar0/ta-sdk/blob/64d14ae7d4a9b7945f35d85ea1027d42c7a001f5/docs/planning/runtime.md#dispatch-and-schedules) through explicit Alchemy bindings. No model hook silently sends a message.

## Architecture

| Area | Product contract |
| --- | --- |
| App structure | Start with ordinary TypeScript files and named exports. Generators write editable code. Explicit registration determines what runs and which operations are public. No mandatory app factory. |
| Model | Keep schema, queries and actions together. Use [`@ta-sdk/db`](https://github.com/thoriqakbar0/ta-sdk/blob/64d14ae7d4a9b7945f35d85ea1027d42c7a001f5/docs/planning/database.md) for portable scoped records backed by Drizzle. Keep dialect choices in the Alchemy stack and mark native dependencies for review. Use Alchemy Domain commands, aggregates, decisions, events and views for business rules that require them. Give each fact one authoritative writer. |
| Types | Preserve Effect success, failure and service requirements through the server boundary. Give the browser typed public references and validated results. Keep server implementations and secrets server-side. |
| Identity and tenancy | Use Better Auth for identity. Personal apps can run without tenancy. Adding `@ta-sdk/tenancy` enables shared workspace ownership. Keep global access explicit. Resolve identity and membership on the server. Scope writes, reads, relationships, unique constraints, caches, subscriptions and background work. Deny unauthorized operations even when invoked directly. |
| UI | Use `useQuery()` for all React reads and `useAction()` for mutations. Each model query defines how its data stays fresh. Provide typed React bindings and editable shadcn-based SaaS components. Include loading, empty, failure and permission states. Apps may use their own frontend. |
| Runtime | Alchemy owns infrastructure, stages, secrets, bindings and deployment. Start with Cloudflare. Allow other Alchemy hosts, including Rivet for keyed durable state. |
| Async and live data | Use explicit triggers for jobs, queues for buffered work, workflows for resumable steps and sagas for compensation. Give live reads an explicit change source and a reconnect and revocation strategy. See [runtime contracts](https://github.com/thoriqakbar0/ta-sdk/blob/64d14ae7d4a9b7945f35d85ea1027d42c7a001f5/docs/planning/runtime.md). |

The proposed `@ta-sdk/core` vocabulary is `query`, `action`, `job` and `workflow`. The default starter adds `model` and field helpers from `@ta-sdk/db`. Models using native Alchemy Domain or external services need no database dependency. The exact signatures remain experimental. Test shorthand against native Alchemy before committing to it.

## Model convention

A **model** groups application data and business behavior. Use `models/` with singular filenames such as `models/contact.ts`, `models/deal.ts` and `models/subscription.ts`. Export operations by name so callers can write `import * as Contact from '~/models/contact'` and reference `Contact.create`.

Use `~/` for app-root imports by default, including nested paths such as `~/rules/workspace`. Keep scoped package imports such as `@ta-sdk/react` unchanged.

When a model grows, split it into `models/contact/` and preserve its public exports through `index.ts`. Keep `Domain` for native Alchemy Domain concepts and imports such as `@alchemy.run/domain`. The planned generator is `ta make:model Contact`.

Accept model names case-insensitively in the CLI. Use singular camelCase for the canonical key (`salesLead`), kebab-case for generated file and directory names (`models/sales-lead.ts` or `models/sales-lead/index.ts`) and PascalCase for the TypeScript namespace (`SalesLead.create`). Keep import paths exact. See [model name resolution](https://github.com/thoriqakbar0/ta-sdk/blob/64d14ae7d4a9b7945f35d85ea1027d42c7a001f5/docs/planning/cli.md#model-name-resolution).

For [personal records](https://github.com/thoriqakbar0/ta-sdk/blob/64d14ae7d4a9b7945f35d85ea1027d42c7a001f5/docs/planning/database.md#smallest-personal-model), omit the scope to use the authenticated owner. A workspace model selects its scope and permission names once. Every field is [private by default](https://github.com/thoriqakbar0/ta-sdk/blob/64d14ae7d4a9b7945f35d85ea1027d42c7a001f5/docs/planning/database.md#field-access). Use `.readonly()` for authorized reads or `.editable()` for authorized reads and writes. Operations can narrow these permissions. A new column cannot silently change a client contract. Use the same scoped operation from UI, CLI, Admin or a job, with the caller's own credentials.

Treat a change of database engine as a [populated migration](https://github.com/thoriqakbar0/ta-sdk/blob/64d14ae7d4a9b7945f35d85ea1027d42c7a001f5/docs/planning/database.md#moving-a-populated-app). Check compatibility, copy and reconcile separately from deploying a new binding. A portable operation must retain its types and behavior across verified adapters.

## Batteries and extension points

Distribute batteries as independently installable scoped packages. First-party packages use `@ta-sdk/*`. Third-party packages such as `@acme/referrals` use the same extension contract. The default app template selects batteries, while core stays independent of them.

**Packages own reusable mechanisms. Apps own business decisions.** A battery can generate editable models, rules, migrations, UI, Admin registration and tests. Use singular filenames in `models/` and `rules/`. A generated rule is the single place to change a product permission. A model references that permission by name.

For example, `ta add tenancy` installs `@ta-sdk/tenancy` and scaffolds `models/workspace.ts`, `models/membership.ts` and `rules/workspace.ts`. The package supplies tenant resolution, scope enforcement, query integration and fixtures. Reuse an existing membership authority. Require an explicit ownership mapping before moving existing data. See the [package map, lifecycle and third-party contract](https://github.com/thoriqakbar0/ta-sdk/blob/64d14ae7d4a9b7945f35d85ea1027d42c7a001f5/docs/planning/batteries.md).

The planned CLI lifecycle is `ta add`, `ta inspect`, `ta update` and `ta remove`. Preview changes, preserve local edits, reject unresolved conflicts and retain customer data. Package management must never silently apply a destructive migration or deploy infrastructure.

A battery is an independently usable SaaS capability. An app can change a rule, swap an adapter through an Effect Layer, replace a panel or use native Alchemy directly. Each battery must work without Admin or React.

Every battery should provide a typed server API, equivalent CLI operations for management and inspection, an optional Admin contribution, documented analytics signals and reproducible tests. If a surface is inapplicable, document why. Use one authorization and validation path across callers.

[Feature flags](https://github.com/thoriqakbar0/ta-sdk/blob/64d14ae7d4a9b7945f35d85ea1027d42c7a001f5/docs/planning/feature-flags.md) are the first battery. Rollout eligibility, authorization and paid entitlements answer separate questions. Other planned capabilities include membership, subscriptions, metering, mail, notifications, storage, search, integrations, AI, rate limits, audit and observability. See the [capability backlog](https://github.com/thoriqakbar0/ta-sdk/blob/64d14ae7d4a9b7945f35d85ea1027d42c7a001f5/docs/planning/README.md#capability-backlog).

## Admin is included by default

The default app template includes `@ta-sdk/admin` as a shared operator console. Headless apps can omit it. **Local Admin starts by default. Shared and production routes stay unmounted until the app explicitly enables them and configures operator access.** Local access requires an authenticated session on loopback. Workspace ownership alone never grants operator privileges.

- The generator registers battery panels in editable app code. Removing a battery removes its contribution. Apps can omit Admin entirely, extend it or replace any panel.
- Admin owns navigation, search, stage and tenant selection, permissions, confirmations and audit display. Batteries own their queries, commands and panel content.
- The shared Users page connects a user's memberships, feature decisions, subscriptions, activity and jobs. Show only authorized data from registered sources. Label unavailable evidence. Clear cached details when the operator switches context.
- Separate read and write permissions. Show affected scope and revision before writes, reject stale edits and record the actor, stage, outcome and change. Apply the same checks to direct requests and CLI calls.

[Admin specification](https://github.com/thoriqakbar0/ta-sdk/blob/64d14ae7d4a9b7945f35d85ea1027d42c7a001f5/docs/planning/admin.md) covers panels, deployment defaults and the first implementation slice.

## Analytics

The optional `@ta-sdk/analytics` battery provides shared event definitions and aggregation. Batteries define what their events mean. Distinguish evaluation, actual exposure, successful use and management changes. A current decision cannot establish historical exposure. Keep operator audits separate from product activity.

Scope reports by stage, tenant and time. Deduplicate events and exclude previews, CLI checks, tests and simulations. Distinguish absent data from zero usage. Require explicit collection, retention, deletion and access policies before recording individual activity.

## CLI and verification

The [CLI spec](https://github.com/thoriqakbar0/ta-sdk/blob/64d14ae7d4a9b7945f35d85ea1027d42c7a001f5/docs/planning/cli.md) defines app commands such as `ta verify`, generators such as `ta make:model Contact` and battery commands such as `ta flag:check`. Admin and CLI operations share authorization and business rules. The CLI must support generation, local development, inspection, management, simulation and verification. Noninteractive commands should offer machine-readable output and meaningful exit codes. Preview remote changes against an explicit stage. Keep local checks independent of deployment credentials.

Use strict type checks, Domain stories, deterministic simulation testing (DST), local integration tests, direct HTTP checks, browser flows and offline Alchemy resource inspection. Report the source, environment, provider mode, result and rerun command. Missing coverage must be visible. See the [verification plan](https://github.com/thoriqakbar0/ta-sdk/blob/64d14ae7d4a9b7945f35d85ea1027d42c7a001f5/docs/planning/verification.md).

Run [throughput benchmarks](https://github.com/thoriqakbar0/ta-sdk/blob/64d14ae7d4a9b7945f35d85ea1027d42c7a001f5/docs/planning/benchmarks.md) explicitly with `ta bench`. Measure durable commits alongside latency and correctness. The primary report is [Markdown](https://github.com/thoriqakbar0/ta-sdk/blob/64d14ae7d4a9b7945f35d85ea1027d42c7a001f5/docs/planning/benchmark-report.md), with a JSON summary for automation. Routine verification never generates load.

## First acceptance scenario

1. Generate a CRM, add tenancy and flags, and customize a generated workspace rule. Repeat installation and verify the rule survives without duplicate registrations. Local Admin lists the battery. A production build with no operator configuration exposes no Admin routes.
2. Find one user who belongs to two workspaces. Explain why a feature is enabled in one and disabled in the other. CLI and Admin agree for the same revision.
3. Inspect historical exposure separately. Running an explanation or a simulation leaves product counts unchanged.
4. Change rollout through an authorized command. Confirm the audit entry. Reject a stale edit and a workspace owner's unauthorized direct request without side effects.
5. Update tenancy and verify the custom rule and existing data survive. Remove Admin and rerun the customer flow. The underlying flag decisions still work.
6. Rehearse a move from local D1 to PostgreSQL on a disposable copy. Preserve user IDs, authorization, rows, flag cohorts and pending deliveries. Demonstrate that a native dependency blocks the move until resolved. Keep the portable app and UI unchanged.

**Open decisions** include the production Admin hosting model, analytics provider, flag state store, live SQL strategy and final helper signatures. The [planning index](https://github.com/thoriqakbar0/ta-sdk/blob/64d14ae7d4a9b7945f35d85ea1027d42c7a001f5/docs/planning/README.md) links the design work and experiments.
