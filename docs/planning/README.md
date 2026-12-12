# Building SaaS with ta-sdk

[Product spec](../../SPEC.md) · Design notes and experiments · December 2026

A developer or coding agent should be able to add a feature, follow it from UI to infrastructure, change a rule and prove the result from a clean checkout. The first test case is a multi-tenant CRM. The harder test is changing it while people are signed in, jobs are pending and customer data already exists.

| Read | Decision it covers |
| --- | --- |
| [Laravel-style conveniences](../../SPEC.md#laravel-style-conveniences) | Direct model calls, optional policies, delivery helpers, local testing and generators |
| [Convention audit](conventions.md) | What the starter handles, what authors must decide and how to test simpler defaults |
| [Portable records](database.md) | The `@ta-sdk/db` contract, native escape hatches and moving populated databases |
| [Scoped batteries](batteries.md) | Package boundaries, optional tenancy, app-owned rules, lifecycle commands and third-party extensions |
| [Shared Admin](admin.md) | A default operator console, battery panels, user analytics and access by environment |
| [Feature flags](feature-flags.md) | The working JSON evaluator and proposed runtime controls, React API and analytics |
| [CRM and API design](crm.md) | What app authors write, where rules live and how to replace a default |
| [Background work and live data](runtime.md) | How queues, workflows, events, actors and reactive reads fit together |
| [CLI](cli.md) | Current commands, proposed generators, battery commands, automation and exit codes |
| [Throughput benchmarks](benchmarks.md) | Load scenarios, correctness checks and the [Markdown report template](benchmark-report.md) |
| [Verification and experiments](verification.md) | How to prove each capability and choose the simplest reliable syntax |

## What works today

This is a private source workspace. Check [package exports](../../package.json) before importing anything from an example. The planned `@ta-sdk/*` names and battery lifecycle commands are design targets.

- [The inbox](../../examples/inbox/README.md) uses the root SDK's session middleware and membership decisions in a real Alchemy Domain model. It tests seats and welcome delivery in memory.
- [Effect contacts](../../examples/effect-contacts/README.md) exercises Better Auth, typed HTTP, permissions, Drizzle and local D1 through a Worker. Its SQL predicates are explicit.
- [The sandbox](../../TESTING.md) and [six-app harness](../../benchmarks/README.md) run local verification. The [agent skill](../../skills/ta-sdk/SKILL.md) starts from the Worker example.
- [Feature flags and deterministic simulations](../../examples/flags/README.md) are available through `ta-sdk/flags`, `ta-sdk/dst` and the [local CLI](../../README.md#use-the-cli).
- The five helpers, React hooks, SaaS UI components, automatic scoping and durable workflow adapters below are proposals. These documents use illustrative TypeScript.

## Design principles

1. **Keep Alchemy visible.** The app owns its Domain models, APIs, policies, jobs and stack. Alchemy manages resources, bindings, stages and deployment. Cloudflare is the first target. Evaluate Rivet and other Alchemy hosts where the workload warrants it.
2. **Make the common edit local.** Use named exports and predictable files. File names help people find code. Explicit imports and an API allowlist decide what runs and what clients can reach. No application factory, directory scanner or second infrastructure manifest.
3. **Keep types intact.** Retain Effect's success, error and required-service types through the entire operation. Derive client inputs, forms and error cases from typed contracts. Support plain functions for simple decisions and native Effect programs for advanced ones.
4. **Make customization incremental.** Change a setting, replace one decision, supply an Effect Layer for an external system, or own the full Alchemy implementation. Keep callers stable whenever the public contract stays the same.
5. **Make failure observable.** Every capability needs a working example, a denied or failed path and a way to inspect the outcome locally. Measure repeatable results before adding shorthand.
6. **Keep batteries optional.** Scoped packages provide runtime behavior and generators. Product-specific rules and models live in the app. A personal app can omit tenancy entirely.

## Five candidate helpers

| Helper | Job | Native route when more control is needed |
| --- | --- | --- |
| `model` from `@ta-sdk/db` | Define portable owned records and scoped operations | Drizzle schema, SQL migration and Alchemy-managed database |
| `query` | Read authorized data | Drizzle query or Alchemy Domain view, stream or query |
| `action` | Request a change | Transaction or Alchemy command and aggregate decision |
| `job` | Handle one event, queue delivery or schedule | Domain policy, queue consumer or cron trigger |
| `workflow` | Run a resumable sequence of steps | Alchemy workflow or Domain saga |

The four operation helpers belong to `@ta-sdk/core`. Test these helpers individually. A helper earns its place when it removes repeated integration code and still exposes the native contract. Keep authentication, billing, storage and other capabilities independently usable.

## Where the ideas come from

| Inspiration | Adopt | Limit |
| --- | --- | --- |
| Next.js and Rails | Predictable files, editable generators and familiar operations | A file's location alone cannot grant public access |
| Laravel | Policies, validation, relations, dispatch, schedules, notifications, factories, assertions and Tinker | Direct model calls stay available. No mandatory controllers, lazy database reads or global mutable test state |
| Go, Rust and PHP | Small interfaces, explicit failures and named options | Preserve the existing TypeScript and Effect type system |
| Convex | Data, backend code, live reads and infrastructure reviewed together | A SQL query needs a defined change source before it can be live |
| Rivet and Temporal | Addressable state, durable steps and recovery after interruption | Choose delivery and consistency guarantees for each host |
| shadcn/ui | App-owned components with accessible defaults | The server remains responsible for authorization |

## Capability backlog

These are product needs. Package boundaries are open.

| Area | Planned behavior | First useful proof |
| --- | --- | --- |
| Identity and tenancy | Better Auth sessions, OAuth, passkeys, organizations, invitations, roles and personal workspaces | Revoke a role during an active session |
| Data and models | Scoped CRUD, relations, migrations, transactions, commands, invariants and projections | Race two writers for the last seat |
| Live data and collaboration | Reactive reads, pagination, optimistic updates, reconnects and presence | Switch workspaces with a pending write |
| Background execution | Events, queues, delayed jobs, cron, durable workflows and actors | Resume an interrupted import without duplicates |
| Commerce | Alchemy-managed catalog, checkout, subscriptions, portal, entitlements, quotas and usage metering | Replay payment events after a downgrade |
| Files and search | R2 or S3 uploads, signed downloads, attachments, full-text and semantic search | Keep another tenant's documents out of results and downloads |
| Communication | React Email templates, transactional mail, in-app and push notifications, preferences | Retry a delivery after losing its acknowledgement |
| Integrations | Inbound and outbound webhooks, provider adapters, retry and replay | Reject tampered input and deduplicate valid retries |
| AI | Inference, streaming, embeddings and persistent agents | Interrupt a stream and reconcile usage once |
| Admin and analytics | Shared operator console, battery panels, user activity and tenant-scoped reports | Explain a flag for one user across two workspaces without recording a new exposure |
| Operations | Rate limits, feature flags, audit trails, structured logs, metrics and OpenTelemetry traces | Trace one action through a retried job without exposing secrets |
| UI | Editable shadcn screens for sign-in, workspace switching, invites, plan selection, billing and usage | Exercise loading, empty, error and permission states in a browser |
| Infrastructure | Alchemy stack, typed bindings, secrets, DNS, deployment stages and previews | Trace a provider binding offline and distinguish deployment checks |
| Developer tools | Local fixtures, generators, inspection, time control, verification and CI reports | Reproduce a failure in a clean checkout from one command |

## Suggested build order

1. Start with a personal app, add tenancy and edit its generated workspace rules. Prove one contact create/list flow through two workspaces, a denied write and an upgrade. Compare explicit operations with shorthand.
2. Add a bulk import and a live progress view. This forces a decision on delivery identity, consistency, cancellation and authorization across requests.
3. Add paid capacity and a delayed follow-up. Test downgrade, retry, revocation and recovery with a controlled clock.
4. Rehearse a populated database change and a headless install. Compare the public operations and stored outcomes before and after each change.
5. Reuse those pieces in booking and metered AI. Promote repeated patterns only after a second product exercises them.

The [experiment plan](verification.md) defines the evidence needed at each step.
