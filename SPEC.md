# ta-sdk product specification

**Working spec · December 2026.** This document defines the product target. The [implementation inventory](https://github.com/thoriqakbar0/ta-sdk/blob/64d14ae7d4a9b7945f35d85ea1027d42c7a001f5/docs/planning/README.md#what-works-today) distinguishes working code from design sketches.

## Product

ta-sdk is a TypeScript SDK and verification harness for building SaaS apps on
Alchemy Domain. A developer or coding agent should be able to start from a clean
checkout, trace a user action to its data and infrastructure, change one business
rule, and prove the change without losing existing customer data.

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

### Application entry point

Use native Effect wherever it already expresses the concept clearly. Introduce an
`@ta-sdk` abstraction only when it meaningfully simplifies application development.

`app.ts` exports a named Effect Layer, `App`. Compose packages with ordinary
TypeScript imports and Effect layers. A package can provide several services.
There is no SDK module registry, `defineModule()` or `defineApp()`.

For a CRM whose services can initialize independently, the entry point looks
like this. The package export names are illustrative.

```ts
// app.ts
import { Layer } from 'effect'
import { Auth } from '@ta-sdk/auth'
import { Tenancy } from '@ta-sdk/tenancy'
import { Billing } from '@ta-sdk/billing'

export const App = Layer.mergeAll(
  Auth.layer,
  Tenancy.layer,
  Billing.layer,
)
```

`Layer.mergeAll` combines independent layers. If tenancy needs auth during
construction, wire that dependency explicitly. Use `Layer.provideMerge` to keep
both services available to the app, or `Layer.provide` to keep auth internal.

```ts
const identity = Tenancy.layer.pipe(Layer.provideMerge(Auth.layer))
export const App = Layer.mergeAll(identity, Billing.layer)
```

Keep the verified actor, workspace and branch local to each request. Two
simultaneous requests using the same app layer must never share that context.
Tests can substitute layers without changing business logic.

Importing `App` describes available services. It does not start a server,
provision infrastructure or publish operations. Package configuration syntax,
runtime startup and the exact registration syntax remain open. Operations
still require explicit selection before clients can call them.

### Alchemy Domain foundation

**Every `@ta-sdk/*` feature uses Alchemy Domain (`@alchemy.run/domain`) internally.**
Standard CRUD and custom operations share one execution path. A developer can start
with a model and a page without writing a second set of Domain declarations.

- **Reads.** Serve model queries through authorized Domain views. A live query needs
  a declared change source. Recheck access before disclosing updates and on reconnect.
- **Writes.** Route create, update, delete and custom actions through Domain commands.
  Give each fact one authoritative writer. A generated CRUD helper cannot write
  directly to a table to skip a business rule.
- **Tenancy and permissions.** Resolve the actor and scope on the server. Apply the
  same app rules to commands and view reads, including calls from CLI and Admin.
  Explicit `api()` registration controls client reachability separately from access.
- **Background work.** Jobs and workflows invoke the same Domain operations when
  reading or changing business state. Preserve identity and scope across retries.
  Recheck authority before delivery.

Alchemy manages infrastructure and bindings. Storage adapters handle persistence.
Drizzle is the proposed adapter for portable SQL records. Keep dialect choices
in the Alchemy stack and flag native dependencies for review. The adapter can change without
changing which Domain operation owns a fact.

The foundation is settled. How a model maps to aggregates and events, how a workflow
resumes on each host, and how SQL changes reach a watched view still need prototypes.

### Package and runtime contracts

| Area | Product contract |
| --- | --- |
| App structure | Start with ordinary TypeScript files and named exports. Generators write editable code. Explicit registration determines what runs and which operations are public. No mandatory app factory. |
| Model | Keep schema, queries and actions together. Generate scoped CRUD over Domain. |
| Types | Preserve Effect success, failure and service requirements through the server boundary. Give the browser typed public references and validated results. Keep server implementations and secrets server-side. |
| Identity and tenancy | Use Better Auth for identity. Personal apps can run without tenancy. Adding `@ta-sdk/tenancy` enables shared workspace ownership. Keep global access explicit. Resolve identity and membership on the server. Scope writes, reads, relationships, unique constraints, caches, subscriptions and background work. Deny unauthorized operations even when invoked directly. |
| UI | Use `useQuery()` for all React reads and `useAction()` for mutations. Each model query defines how its data stays fresh. Provide typed React bindings and editable shadcn-based SaaS components. Include loading, empty, failure and permission states. Apps may use their own frontend. |
| Runtime | Alchemy owns infrastructure, stages, secrets, bindings and deployment. Start with Cloudflare. Allow other Alchemy hosts, including Rivet for keyed durable state. |
| Async and live data | Use explicit triggers for jobs, queues for buffered work, workflows for resumable steps and sagas for compensation. Give live reads an explicit change source and a reconnect and revocation strategy. See [runtime contracts](https://github.com/thoriqakbar0/ta-sdk/blob/64d14ae7d4a9b7945f35d85ea1027d42c7a001f5/docs/planning/runtime.md). |

The proposed `@ta-sdk/core` vocabulary includes `query`, `action`, `job` and `workflow`.
The default starter adds `model` and field helpers from `@ta-sdk/db`. Core can run
without the SQL package. The exact signatures remain experimental. Test shorthand
against native Alchemy Domain before committing to it.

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

A battery is an independently usable SaaS capability. An app can change a rule,
swap an adapter through an Effect Layer, replace a panel or supply native Domain
operations. Each battery must work without Admin or React.

Every battery should provide a typed server API, equivalent CLI operations for management and inspection, an optional Admin contribution, documented analytics signals and reproducible tests. If a surface is inapplicable, document why. Use one authorization and validation path across callers.

Feature flags are the first battery. Keep rollout eligibility, permissions and paid entitlements independent.

## Workspace tenancy

`@ta-sdk/tenancy` lets one app keep personal and shared records side by side. A
workspace owns shared records. A user can belong to several workspaces with different
roles in each. Removing a member leaves the workspace's records and subscription intact.

### What the developer declares

Omit the scope for personal records. For shared records, select the workspace or a
model owned by that workspace. Keep role grants in one editable app file. The
following signatures and role names are proposals.

```ts
// rules/workspace.ts
import { roles } from '@ta-sdk/tenancy'

export const permissions = roles({
  viewer: ['documents.read'],
  editor: ['documents.read', 'documents.create'],
})
```

```ts
// models/document.ts
import { api } from '@ta-sdk/core'
import { model, text } from '@ta-sdk/db'
import { workspace } from '@ta-sdk/tenancy'

const Document = model({
  title: text().editable(),
}).scope(workspace).policy({
  read: 'documents.read',
  create: 'documents.create',
})

export const documents = api({
  list: Document.list,
  create: Document.create,
})
```

The starter binds the app's permission map to the membership lookup once. Scope selects
the records, policy decides what the caller may do, and `api()` selects client-callable
operations. Registering an operation grants no permission. Deny an operation without a
matching grant. Workspace roles confer no implicit billing or operator rights.

### Identity and membership

- **Actor** — Verified session or explicitly bound service identity. Derive identity on
  the server. Ignore client claims of role or ownership.
- **Workspace** — App workspace record or mapped organization. Use a stable ID. A
  display name or slug may change.
- **Membership** — One authority for each user and workspace pair. Resolve current
  status and grants. A pending invitation grants no access.
- **Invitation** — The same membership authority. Require an authorized inviter and
  verify the accepting identity. Reject expired or revoked invitations. Replaying
  acceptance cannot duplicate membership or restore revoked access.

If Better Auth organizations already manage membership, reuse that authority. Otherwise
scaffold an app-owned membership model with a unique user and workspace pair. Stop
before generating storage if the authority is ambiguous.

### Selecting and enforcing a workspace

The proposed default lets each tab select its own workspace. The client attaches the
target ID to every shared operation. A saved preference may initialize the picker. It
cannot redirect a pending request. A personal operation always uses its authenticated
owner.

1. Resolve the actor and requested workspace on the server. Reject missing, unknown or
   inaccessible targets without revealing another workspace's records. Never fall back
   to personal ownership or another membership.
2. Resolve current membership and the named permission before access. Provide the
   verified actor and workspace to the operation through Effect services. Apply the same
   checks to React, HTTP, CLI, Admin and delegated work.
3. Derive ownership on insert. Reject attempts to write ownership fields. Constrain
   reads, writes, joins, relationships, counts and cursors to the verified workspace. A
   workspace-unique value may repeat in another workspace. A reference to another
   workspace's record must fail even when the actor belongs to both.
4. Partition caches and subscriptions by stage, actor, workspace and query inputs. On a
   switch, detach the old subscription and discard late results from the previous
   selection. On revocation, stop delivery and clear affected client state. Reauthorize
   before resuming a stream.
5. Carry the initiating identity, workspace, operation and delivery ID into queued work.
   Recheck current access after a wait and before an external effect. Withhold delivery
   on revocation. Never retry as a more privileged identity.

### Model-defined scopes

**Locked for v1.** A workspace is the tenant boundary. A model directly owned by
that workspace can serve as one child scope when another model selects it with
`.scope(Model)`. The app names the child. Branches, warehouses and campuses use the
same mechanism. Reject personal models, cycles and deeper nesting as scope targets
during registration.

```ts
import { belongsTo, integer, model, text } from '@ta-sdk/db'
import { workspace } from '@ta-sdk/tenancy'

export const Branch = model({ name: text().editable() }).scope(workspace)
export const Product = model({ name: text().editable() }).scope(workspace)

export const Inventory = model({
  product: belongsTo(Product),
  quantity: integer().default(0).readonly(),
}).scope(Branch)
```

Here the catalog belongs to the workspace. Each branch keeps its own stock for a
product. Selecting a branch leaves the catalog workspace-wide. The example declares
ownership only. The app still selects permissions and public operations.

**Access.** Resolve the actor, workspace and branch together in Domain middleware.
Verify current workspace membership, branch ownership and the requested permission
before serving a view or handling a command. An app can assign different roles to
one member in different branches. Access to every branch requires an explicit grant.
Reject a missing or mismatched branch without widening the request to the workspace.
Provide the verified scope through Effect services.

**Isolation.** Derive both ownership keys on writes. Include the child key in scoped
queries, joins, uniqueness checks, cursors, caches, subscriptions and queued work.
Allow an authorized reference to a parent resource in the same workspace, such as
the product above. Reject ordinary links to sibling branches. A consolidated report
uses a separately authorized view over only the branches the caller may read.

**Revocation.** A branch grant change must trigger reauthorization of affected
watches even when inventory has not changed. Stop unauthorized delivery and clear
affected caches. Losing workspace membership cuts off every child scope. Recheck
both levels before resuming work or delivering a queued result.

**Domain example.** For inventory, key each stock aggregate by workspace, branch
and product. An adjustment command rejects negative stock. A transfer between two
branches in one workspace requires permission at both ends. Use an Alchemy Domain
decision to commit the debit and credit together or reject both. The app defines
this business operation explicitly.

### Adoption and verification

`ta add tenancy --dry-run` shows the membership authority, generated files, migrations
and registrations. Installing twice preserves edited rules and existing grants. `ta
inspect tenancy` traces a shared operation to its scope, permission and membership
source. Installing tenancy leaves existing personal models and rows unchanged.

To transfer existing data, require an explicit mapping from records to workspaces. Check
unmapped rows, conflicting unique values and cross-workspace relationships before
switching ownership. Reconcile counts and access under the new scope. A failed rehearsal
leaves personal access unchanged.

Use one user who edits workspace A and views workspace B, plus a second user who belongs
only to B. Verify these outcomes through direct server calls and the applicable UI.

- Open A and B in separate tabs. Create in both. Only A accepts the write. Neither tab
  changes the other's target.
- Send A's record ID, cursor or relationship through B. No record, count or write
  crosses the boundary.
- Switch from A to B while A's query is in flight. A's late response cannot populate B's
  view.
- Revoke A while a stream and queued delivery are active. The next direct call fails,
  the stream stops and the worker withholds delivery. B still works.
- Reinstall tenancy, then rehearse a transfer with a missing mapping. One authority and
  one registration remain. The transfer stops without changing ownership.

For child scopes, give one member edit rights in Jakarta and read access in Bandung.
Use a shared product and a second workspace with its own branch.

- Verify identical catalog access and independent stock counts. Reject a forged
  branch from the second workspace and a Jakarta cursor replayed in Bandung.
- Deny a transfer to Bandung without changing either balance. Grant transfer rights
  at both ends, retry the same successful command ID and verify exactly one transfer.
- Revoke Jakarta access while stock is unchanged. Its watch stops and queued work
  cannot deliver. Bandung remains readable until workspace membership is revoked.
- Reject a child of a child at registration before provisioning any resources.

## Billing, subscriptions and usage

`@ta-sdk/billing` should let an app answer three questions for a personal account or workspace. What plan is active? What does it allow? Which verified change explains the answer?

### What the app declares

`ta add billing` previews an editable catalog, a subscription model, billing permissions, migrations, provider bindings and test fixtures. Reuse existing account and membership records. The app chooses who pays, who can manage billing and which actions consume capacity. Adding billing to an existing app requires an explicit mapping for existing customers and usage.

This proposed catalog illustrates an app's choices. The amounts are in minor currency units. The starter supplies no prices.

```ts
// billing.ts
import { plan } from '@ta-sdk/billing'

export const free = plan({ limits: { seats: 2 } })
export const pro = plan({
  monthly: { amount: 2900, currency: 'usd' },
  limits: { seats: 10 },
  features: ['exports'],
})
```

Resolve stable plan keys to stage-specific products and prices on the server. Alchemy declares the catalog resources, webhook endpoint and secret bindings. A catalog edit must show its impact on existing subscriptions before any provider change. Keep provider IDs, credentials and raw receipts out of public model results.

### From checkout to access

| Operation | Required behavior |
| --- | --- |
| Read subscription | Return the authorized account's current plan, effective dates, entitlement revision, usage and any pending change. Distinguish unavailable evidence from a free plan. |
| Start checkout or open the billing portal | Resolve the account and management permission on the server. For checkout, resolve an allowed plan key to its price and persist the account and request identity before contacting the provider. Reuse that identity on retry. Open the portal only for the account’s linked customer. A redirect or canceled checkout leaves access unchanged. |
| Receive a provider event | Verify the original request with the stage's provider binding. Match the first activation to a stored checkout before linking the customer and subscription. Require that link for later events. Reject invalid requests and isolate unmapped events for review without granting access. |
| Reconcile subscription | Deduplicate provider deliveries and apply each business change once. Resolve ambiguous ordering against the provider's current state. Persist the receipt, subscription revision and any follow-up intent together. A stale activation cannot undo a cancellation. |
| Renew or change plan | Apply the verified change at its effective time. Show scheduled cancellation separately from current access. A clock tick alone cannot prove renewal. The app declares trial, grace, proration and failed-payment rules explicitly. |
| Downgrade | Retain prior records. Reject new writes that exceed the reduced limit, allow usage to fall and recheck queued paid work before execution. Explain skipped work to authorized callers. |

The provider establishes payment facts. The app's subscription model determines entitlements. A permission decides who may perform an action. [Feature flags](https://github.com/thoriqakbar0/ta-sdk/blob/64d14ae7d4a9b7945f35d85ea1027d42c7a001f5/docs/planning/feature-flags.md) decide who receives a rollout. An export gated by all three requires all three checks, including when a worker runs it later.

### Capacity and metering

**Seats measure current occupancy.** Admit a member and consume the seat in one transaction or aggregate decision. If two requests compete for one remaining seat, exactly one succeeds. The other receives a typed limit error and produces no invitation, charge or notification. The app specifies whether pending invitations reserve capacity and when reservations expire.

**Metered usage measures completed work over a period.** Declare the unit, billable event, account, period boundaries and correction policy. Record each event under a stable business identity. Replaying a job must reuse that identity. Reject conflicting quantities for the same event. Preserve the original entry when applying a correction.

Expose recorded, pending and provider-acknowledged quantities separately. Reconcile an uncertain provider response before resubmitting. Compare invoice quantities with the ledger for the same account and period. Surface discrepancies for review. Product analytics may be disabled or deleted independently of billing evidence.

### Inspection and recovery

CLI and optional Admin views use the same authorized operations. Show the selected stage and account, plan source, last verified change, current limits, usage period and unresolved discrepancies. Separate inspection from permissions to change a subscription or replay a delivery. Preview the affected account and expected revision, reject stale edits and audit the outcome. Viewing a subscription never starts checkout, sends a notification or records usage.

## How other batteries work together

The [capability backlog](https://github.com/thoriqakbar0/ta-sdk/blob/64d14ae7d4a9b7945f35d85ea1027d42c7a001f5/docs/planning/README.md#capability-backlog) describes product needs. The following boundaries apply even when an app replaces a provider or omits the console.

| Capability | Contract | Failure to exercise |
| --- | --- | --- |
| Auth and tenancy | Better Auth establishes identity. The membership authority resolves current workspace roles and invitations. Keep billing management and operator grants separate. | Revoke access while a session is active and a paid export is waiting. Neither a direct call nor the worker may bypass revocation. |
| Feature flags | Use stable, versioned cohorts and scoped overrides. Explain the decision, reason, bucket and revision without recording exposure. | Disable a rollout during a paid subscription. Preserve entitlement and stop new gated actions. |
| Jobs and workflows | Commit dispatch intent with the originating change. Preserve delivery IDs, handler versions and completed steps across retries. Recheck authority after waits. | Restart after a committed step but before acknowledgement. Resume without repeating the committed effect. |
| Mail and notifications | Bind channels explicitly. Resolve authorized content and preferences at delivery. Track outcomes per account, event, recipient and channel. | Retry failed push after successful mail. Reconcile an uncertain send before repeating it. |
| Storage and search | Scope uploads, indexes, queries and download grants to the owner. Reauthorize results against the source record before disclosure. | Remove access before indexing catches up. A stale result cannot reveal a title, snippet or fresh download link. |
| Integrations | Verify inbound requests and map them to known connections. Keep outbound delivery IDs, receipts and replay permissions per account. | Reject tampered input and replay a valid event twice with one committed outcome. |
| AI and rate limits | Declare provider, account budget, request window and metering unit. Apply rate limits independently of plan capacity. | Interrupt a stream and reconcile actual usage once. Distinguish a temporary rate limit from exhausted paid capacity. |
| Audit and observability | Trace an operation through its jobs, retries and provider receipts using stable IDs. Redact secrets and private payloads. Preserve authorized management history independently of optional analytics. | Follow a failed renewal through recovery without exposing another account's data or counting a replay as product activity. |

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

### Verify the Domain execution path

Trace a generated `Document.create` from the public API to its Domain command and
read the result through the authorized `Document.list` view. Repeat the create with
a fresh input through the CLI. Verify that both callers reach the same command and
each accepted request commits once. Revoke membership and retry through direct HTTP
and a queued job. Assert no new record, event for a successful create or delivery.
Fail verification if a generated helper succeeds with the Domain handler disabled.

### Battery verification

Use a controlled clock, two accounts with a shared user, a simulated payment provider and isolated delivery fakes. Run the same business operations through the server API, direct HTTP, CLI and applicable UI. Label provider simulations separately from sandbox or live evidence.

1. Install tenancy, billing and flags twice. Preserve an edited workspace rule, existing data and one registration per contribution. Check local panels and the absence of unconfigured production Admin routes.
2. Cancel checkout and verify that access stays unchanged. Start a new checkout and deliver its verified activation twice for one account. Only that account gains paid access. Give the shared user opposite rollout decisions across the two accounts. Compare CLI and Admin explanations for each decision at the same revision. Inspect historical exposure and confirm that simulations leave counts unchanged.
3. Race two additions for the last seat. Replay a metered export after a lost acknowledgement. Verify one admission, one usage entry and one provider acknowledgement for the export.
4. Change rollout through an authorized command and inspect its audit. Reject stale and unauthorized direct edits without side effects. Revoke membership while work is queued and verify that the worker withholds delivery.
5. Simulate renewal, schedule a downgrade and replay an older activation. Compare the invoice, ledger, remaining access and retained records. Update tenancy and remove Admin. Repeat the customer flow with the same rules and data.
6. Rehearse a move from local D1 to disposable PostgreSQL. Demonstrate that a native dependency blocks the move until resolved. Preserve identities, authorization, rows, flag cohorts, subscription revisions, usage, receipts and pending deliveries without changing portable app or UI code.

**Open decisions** include the production Admin hosting model, analytics provider, flag state store, live SQL strategy and final helper signatures. The [planning index](https://github.com/thoriqakbar0/ta-sdk/blob/64d14ae7d4a9b7945f35d85ea1027d42c7a001f5/docs/planning/README.md) links the design work and experiments.
