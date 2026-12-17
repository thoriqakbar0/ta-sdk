# ta-sdk product specification

**Working spec · December 2026.** This document defines the product target. The [implementation inventory](https://github.com/thoriqakbar0/ta-sdk/blob/64d14ae7d4a9b7945f35d85ea1027d42c7a001f5/docs/planning/README.md#what-works-today) distinguishes working code from design sketches.

## Product

ta-sdk is a TypeScript SDK and verification harness for building SaaS apps on
Alchemy Domain. A developer or coding agent should be able to start from a clean
checkout, trace a user action to its data and infrastructure, change one business
rule, and prove the change without losing existing customer data.

The reference product is a [multi-tenant CRM](https://github.com/thoriqakbar0/ta-sdk/blob/64d14ae7d4a9b7945f35d85ea1027d42c7a001f5/docs/planning/crm.md). It exercises contacts, deals, permissions, paid limits, live updates, imports and scheduled follow-ups. Validate reusable patterns against a second product before making them core conventions.

## Convention over configuration

**Framework principle (locked).** Design every API around convention over
configuration for Alchemy. Developers declare data and business intent.
Derive safe Alchemy wiring, Domain behavior and execution strategies from
those declarations. Keep common usage clear at the call site. Use native
Effect where it is clear, simplify repetitive setup and preserve access to
native Alchemy and Effect APIs for advanced cases.

**Generate the wiring. Declare the business decision once.** A new app starts locally
with Better Auth, personal ownership, portable records, authenticated local Admin,
fixtures and a smoke test. The starter writes editable TypeScript. `ta add` extends it
without changing existing ownership, grants or data. Use `ta inspect` to trace a
default to its source and `ta verify` to check an override.

Start with one model file and a page. No controller, global store or UI framework is mandatory. A generator can prepare imports, tests and registration. Only explicitly selected operations enter the public API. Never infer an operator grant, price, analytics consent, external side effect or production target from a filename. The [convention audit](https://github.com/thoriqakbar0/ta-sdk/blob/64d14ae7d4a9b7945f35d85ea1027d42c7a001f5/docs/planning/conventions.md) lists defaults, overrides and rejection criteria across the stack.

### Laravel-style conveniences

A page can use typed references such as `Contact.list` and `Contact.create`. No
controller is required or generated, even with `--all`. A custom operation is a named
TypeScript export. The app can extract shared functions without registering another
layer.
Cover loading, empty, failure and permission states in editable starter components.

- Start with [validation, relationships and scoped reads](https://github.com/thoriqakbar0/ta-sdk/blob/64d14ae7d4a9b7945f35d85ea1027d42c7a001f5/docs/planning/database.md#validation-and-relationships). Bind a [policy](https://github.com/thoriqakbar0/ta-sdk/blob/64d14ae7d4a9b7945f35d85ea1027d42c7a001f5/docs/planning/crm.md#contact-policy) once when operations share a permission map.
- Generate [editable files](https://github.com/thoriqakbar0/ta-sdk/blob/64d14ae7d4a9b7945f35d85ea1027d42c7a001f5/docs/planning/cli.md#generators-and-tinker), seed a scenario and inspect it with local Tinker. Use [factories, assertions and isolated fakes](https://github.com/thoriqakbar0/ta-sdk/blob/64d14ae7d4a9b7945f35d85ea1027d42c7a001f5/docs/planning/verification.md#factories-and-fakes) to reproduce a failure.
- [Dispatch a job, declare a schedule or notify a user](https://github.com/thoriqakbar0/ta-sdk/blob/64d14ae7d4a9b7945f35d85ea1027d42c7a001f5/docs/planning/runtime.md#dispatch-and-schedules) through explicit Alchemy bindings. No model hook silently sends a message.

## Architecture

### Infrastructure through Alchemy (hard rule)

Every infrastructure operation must go through Alchemy. This applies to
all packages, CLI commands and background jobs, at deploy time and runtime.
Use Alchemy resources and bindings for stages, secrets, storage, networking,
managed pools, backup infrastructure, provisioning and teardown.

If a capability is missing, add an Alchemy integration or report it as
unsupported. Never bypass Alchemy with a separate provider management client.
Verify that removing the required binding stops the operation before any
provider change. Trace every infrastructure change to its Alchemy declaration.

Effect manages application lifetimes. Drivers use the resulting bindings
for data access and local connection reuse. Neither owns infrastructure.

### API decision criteria

Compare alternatives against the same eleven criteria.
Use the same example and failure case for each alternative.

1. Correctness
2. Security (mandatory pass/fail)
3. Native compatibility
4. Readability
5. Minimalism
6. Type safety
7. Composability
8. Performance
9. Extensibility
10. Agent experience
11. Convention over configuration

**Security by default (locked).** Reject designs that fail the security
criterion regardless of other scores. Require explicit authority to expand
privileges, disclose additional data, perform destructive operations or
trigger external effects. Deny the operation before execution when authority
cannot be established. Include a negative test with each decision.

For criterion 11, show what the SDK derives from existing declarations,
what the developer must decide and how to inspect or override a default.
For example, a typed inventory reference can identify a transfer participant.
The developer still specifies the quantity and the business rule for a
shortfall. Reject ambiguous input before writing.

### SEC-11 — Incident response by default

Every security-sensitive feature must explain how the SDK detects abuse,
limits damage, preserves evidence and verifies recovery. Provide these
defaults without requiring Admin, analytics or custom application hooks.
Use the following baseline when specifying each feature.

- Record a redacted security event for suspected abuse. Correlate events
  by incident, stage, affected scope, actor, executor and operation. Include
  timestamps, decisions and outcomes. Protect evidence from ordinary edits.
  Never record credentials, raw cookies or private request bodies.
- Identify which events the SDK observes directly and which require
  provider audit feeds. Report missing or stale coverage to operators.
  A quiet SDK log cannot rule out direct use of a provider credential.
- Deny invalid requests immediately. Distinguish suspicion from confirmed
  compromise. A failed login alone cannot disable an account or workspace.
  Deduplicate repeated signals and limit alert volume.
- Apply existing revocation rules to confirmed compromise. Invalidate
  affected sessions and delegated authority, stop pending disclosure and
  recheck queued work. Preserve unrelated tenants. Record failed or pending
  containment separately from confirmed success.
- Make incidents visible to authorized operators through server and CLI
  operations. Notify only configured recipients through approved channels.
  Retry failed delivery independently of containment. Surface delivery gaps.
- Require SEC-04 authority for broader actions such as shutting down a
  workspace, rotating infrastructure credentials or restoring data. Route
  infrastructure changes through Alchemy. Before closing an incident, verify
  old access is denied and legitimate access works after secure recovery.

Rehearse a compromised CLI session with a pending export and an active
watch. Confirm the old credential, refresh and delegated retry all fail.
Repeat the signal during an alert outage. Expect one incident, no duplicate
effects, visible notification failure and uninterrupted access for an
unaffected account. Verify recovery without reactivating the old session.
Detection thresholds, escalation, evidence retention and recovery policy
remain open for individual decisions.

### Agent experience

Evaluate each API from a coding agent's perspective. Starting with a call site
and the repository alone, can the agent find the contract, make a scoped change
and verify it without relying on chat history? For example, ask it to add a
discount action, identify the permitted reply fields and test a failed retry.
Check whether types, examples and diagnostics lead it to the correct behavior.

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
Use Drizzle ORM for SQL generation, joins and persistence, Drizzle Kit for
migration generation and Effect SQL through Drizzle's Effect drivers for
connectivity. Derive table definitions from the SDK models. Keep dialect choices
in the Alchemy stack. Verify driver compatibility on D1 and PostgreSQL before
implementation. D1 supports atomic batches but lacks interactive transactions.
Preserve Domain ownership and atomicity on each supported adapter.

The foundation is settled. How a model maps to aggregates and events, how a workflow
resumes on each host, and how SQL changes reach a watched view still need prototypes.

### Stages and backup (locked boundary)

Use native Alchemy stages for development, previews, staging and production.
Select Effect Layers in the stack using the active stage. Keep migrations
and seeding in `@ta-sdk/db`. No separate environment package is required.

The optional `@ta-sdk/backup` battery coordinates backup and recovery.
Applications can use provider recovery directly without installing it.
Creating a stage never authorizes copying production data or credentials.
Scheduling, retention, sanitization and restore procedures remain open.

Verify that staging and production can use the same workspace ID with
different placements and credentials. Deploy staging without the battery
and confirm that it runs independently and leaves production untouched.

### SEC-04 — Execution authorization (locked)

Generate an immutable plan for sensitive operations across CLI, Admin, CI
and direct calls. Apply a risk policy automatically. A narrow standing grant
may authorize routine work. Require explicit approval for destructive actions.
Apps may require stricter rules such as two distinct authorized reviewers.
Use Alchemy for infrastructure identity and execution. Keep approval checks
shared across packages.

Bind approval to the operation, actor, permitted executor, approvers, policy,
stage, resolved source and destination, artifact digest, expected revisions
and expiry. Resolve resources from trusted bindings. Reject a production
target in local development regardless of its label. Before execution and
each irreversible step, verify current authority and the approved inputs.
Stop on missing evidence, expiry or revocation. A material change requires
a new plan and authorization. Audit the outcome. An authorized retry of a
completed plan returns its recorded outcome without repeating effects.

Separate backup creation, download, export and restore grants. Authorize
both ends of a restore. Before exposing a staging copy, enforce sanitization,
remove production credentials, disable live deliveries and reconcile revoked
grants. Verify that changing SQL or swapping a target after approval blocks
execution before mutation. Test that backup creation alone cannot restore.

### Package and runtime contracts

| Area | Product contract |
| --- | --- |
| App structure | Start with ordinary TypeScript files and named exports. Generators write editable code. Explicit registration determines what runs and which operations are public. No mandatory app factory. |
| Model | Keep schema, queries and actions together. Generate scoped CRUD over Domain. |
| Types | Preserve Effect success, failure and service requirements through the server boundary. Give the browser typed public references and validated results. Keep server implementations and secrets server-side. |
| Identity and tenancy | Use Better Auth for identity. Personal apps can run without tenancy. Adding `@ta-sdk/tenancy` enables shared workspace ownership. Keep global access explicit. Resolve identity and membership on the server. Scope writes, reads, relationships, unique constraints, caches, subscriptions and background work. Deny unauthorized operations even when invoked directly. |
| UI | Specify data freshness per query. Frontend bindings remain open. |
| Runtime | Alchemy owns infrastructure, stages, secrets, bindings and deployment. Start with Cloudflare. Allow other Alchemy hosts, including Rivet for keyed durable state. |
| Async and live data | Use explicit triggers for jobs, queues for buffered work, workflows for resumable steps and sagas for compensation. Give live reads an explicit change source and a reconnect and revocation strategy. See [runtime contracts](https://github.com/thoriqakbar0/ta-sdk/blob/64d14ae7d4a9b7945f35d85ea1027d42c7a001f5/docs/planning/runtime.md). |

The proposed `@ta-sdk/core` vocabulary includes `query`, `action`, `job` and `workflow`.
The default starter adds `model` and field helpers from `@ta-sdk/db`. Core can run
without the SQL package. The exact signatures remain experimental. Test shorthand
against native Alchemy Domain before committing to it.

## Model convention

### 01 — Models as Effect schemas

A **model** is an Effect Schema enriched with persistence metadata, relationships
and typed operations. Export the model by name from a singular file in `models/`.
Alchemy Domain executes its operations. The mapping from SDK models to Domain
models remains open.

```ts
// models/contact.ts
import { Schema } from 'effect'
import { model, text, email, date, boolean, oneOf, belongsTo } from '@ta-sdk/db'
import { Branch } from '~/models/branch'
import { Company } from '~/models/company'

export const Contact = model({
  name: text.min(2).max(100).index().editable(),
  email: email.unique().editable(),
  phone: text.optional().editable(),
  birthday: date.nullable().editable(),
  active: boolean.default(true).editable(),
  status: oneOf('lead', 'customer', 'inactive').default('lead').readonly(),
  company: belongsTo(Company),
  internalNotes: text.optional(),
  tags: Schema.Array(text),
})
  .unique('company', 'phone')
  .index('company', 'name')
  .scope(Branch)
  .recoverable()
  .auditable()

type ContactRecord = typeof Contact.Type
const Contacts = Schema.Array(Contact)
const decodeContact = Schema.decodeUnknownEffect(Contact)
```

The model describes the full server record. Derive separate schemas for create
input, update input and public output. A client must never receive private fields
through reuse of the record schema. Validate with native Effect Schema throughout.

### 02 — Fields

- **02.1** Use immutable field constants. Each modifier returns a new definition.
  Mix SDK fields with native Effect schemas in the same model.
- **02.2** Use `text`, `integer`, `number` (finite), `boolean`, `date` (calendar day),
  `datetime` (instant), `email`, `url` and `oneOf(...)` (literal choices).
- **02.3** Use inclusive `.min()` and `.max()` for text length or numeric value.
  Text also supports `.length()` and `.pattern()`. Use `.check()` for native
  Effect checks.
- **02.4** Fields are required by default. `.optional()` permits omission and
  `.nullable()` permits explicit null. Combine them for both. `.default(value)`
  supplies an omitted value on creation only. An omitted update leaves the stored
  value unchanged.
- **02.5** Fields are server-only by default. `.readonly()` allows client reads.
  `.editable()` allows client reads and writes. Both require operation access.
- **02.6** Declare single-field `.unique()` and `.index()` on fields and composite
  constraints on the model. Prefix both kinds of database keys with `ownerId`
  for personal records, `workspaceId` for workspace records, or both `workspaceId`
  and the child key for child scopes. The database enforces uniqueness. Two
  branches can therefore store the same contact email independently.

**SEC-02 — Field privacy (locked).** Derive generic query permissions from
the caller's current read access. Allow apps to narrow them further. Check
operation and record access independently. Restrict typed clients where
possible and validate every caller-controlled path on the server before
evaluation, including filters, search, sorting, grouping, aggregates,
nested loads and cursors. Keep restriction syntax open.

Trusted server logic may use private fields. Only an explicitly authorized
business operation may disclose an approved derived result. Validate its
output and constrain inputs to prevent callers from isolating private values.
An output schema alone grants no access. Apply field permissions to errors,
bulk results, history, live updates, caches and replayed replies.

Use two contacts differing only in private notes. Generic queries must give
the same public results and errors. Reject a nested filter on notes before
reading either record. Deny a payroll summary without its own grant. With
the grant, return only the approved summary. After revocation, withhold
cached results and retries without repeating a committed write.

### 03 — Persistence (locked)

**03.1 — System fields.** Every persisted model receives an Effect-branded
`id` such as `Id<typeof Contact>`, plus `createdAt` and `updatedAt` as `Date`
values. Derive ownership keys from the verified scope. A branch contact carries
typed `workspaceId` and `branchId` values. Clients cannot set or overwrite system
fields. A contact ID passed to `Deal.find` must fail type checking.

**03.2 — Identifier generation.** Default to configurable Stripe-style IDs with
a stable model prefix, an underscore and a generated suffix. For example,
`contact_01JHXY8K9T4QMB7N2R5C` identifies a contact. Derive the initial prefix
from the model and preserve it across renames. Apps can override the ID strategy.
Every strategy must preserve model-specific types, runtime validation and access
checks. The suffix algorithm and configuration syntax remain open.

**03.3 — Deletion.** Delete records permanently by default. Opt into soft
deletion with `.recoverable()`. It adds a server-managed `deletedAt` timestamp.
Ordinary reads exclude deleted records. Preserve links on soft deletion.
Authorize deletion, restoration and permanent removal independently. Historical
events and backups follow their own retention rules.

**03.4 — Uniqueness after deletion.** By default, only active records reserve
unique values. Use `text.unique({ includeDeleted: true })` to keep a value
reserved until permanent deletion. Support the same option for composite keys.
Enforce uniqueness atomically within the owning scope. If another active record
has claimed the value, restoration returns a typed uniqueness error and leaves
the original record deleted.

**03.5 — Permanent deletion of a referenced record.** A `belongsTo` relationship
defaults to `restrict`. Block deletion while dependent records exist. Opt into
`.onDelete('cascade')` to delete dependents or `.nullable().onDelete('setNull')`
to clear their reference. Reject `setNull` on a non-nullable relationship.
Enforce scope boundaries and business rules throughout the operation.

**03.6 — Audit history.** Opt into `.auditable()` independently of recovery.
Record the verified actor, timestamp and changes. Derive history from Domain
events where they contain enough information. Exclude sensitive fields by
default. Give `Contact.history(id)` its own permission and retention rules.
When both capabilities are enabled, record deletions and restorations too.

**03.7 — Optimistic concurrency.** Every persisted record has a server-managed
numeric `revision`. Pass the record to supply its ID and expected revision, or
pass the ID with an explicit expected revision. These are alternative updates
using the same original snapshot.

```ts
const updateFromRecord = Contact.update(contact, { name: 'Sarah' })
const updateFromId = Contact.update(
  contact.id,
  { name: 'Sarah' },
  { revision: contact.revision },
)
```

The Domain command checks the expected revision and advances it atomically
with the write. If two authorized writers submit changes against the same
revision, only one succeeds. The other receives a typed `Conflict` error and
the first writer's changes remain intact.

### 04 — Relationships

**04.1 — Declaration.** Infer the inverse when unambiguous. A contact's
`company: belongsTo(Company)` gives the company many contacts. A unique
`Profile.user` reference gives the user one profile. Infer the other side of
`belongsToMany(Tag)` too. Require explicit names for ambiguous inverses, such
as `belongsTo(Company).inverse('purchases')` for the buyer on a deal and
`.inverse('sales')` for the seller. Keep relationships private by default.

**04.2 — Foreign keys.** Store a typed `companyId` on the contact. Include
`contact.company` only when loaded. Accept either `{ companyId: company.id }`
or `{ company }` on authorized writes. Reject conflicting inputs and verify
scope and permissions for both forms.

**04.3 — Loading.** Use `.with('company', 'deals.activities')` for explicit,
batched loading. Check paths at compile time and reflect loaded relationships
in result types. Enforce scope and authorization at each step. Avoid a separate
query per parent.

**04.4 — Many-to-many links.** Manage the intermediate table automatically,
including scoped keys and uniqueness. Use
`belongsToMany(Course).through(Enrollment)` when the link carries business data.
Make `Contact.tags.attach(contact, tag)` and `Contact.tags.detach(contact, tag)`
idempotent. Apply `Contact.tags.sync(contact, tags)` atomically with an expected
revision. Check access to both ends.

**04.5 — Filtering.** Use the same fluent `.where()` with object conditions
for fields and relationships. A to-one condition matches the related record.
A to-many condition requires at least one visible related record that satisfies
all conditions in that object. A filter alone never loads a relationship.

```ts
const matchingContacts = Contact
  .where({ active: true, deals: { stage: 'open' } })
  .with('company')
  .list()
```

This Effect returns active contacts with at least one open deal the actor can
read. It loads the company and leaves deals unloaded. The authorized Domain
query uses Drizzle to filter before pagination. Apply scope, visibility and
deletion rules inside the related query too. Multiple qualifying deals must
not duplicate the contact.

**04.6 — Constrained loading.** Accept `where`, `orderBy`, `limit`, `select`
and nested `with` options on a relationship. Apply limits per parent. Keep
parents with zero matching children and return an empty collection for them.

**04.7 — Named aggregates.** Support `count`, `sum`, `avg`, `min` and `max` over
typed paths with independent filters. Aggregate authorized rows and fields in
SQL. A limit on loaded deals must not truncate the revenue calculation.

**04.8 — Field selection.** Infer the result from `.select()` and nested
selections. Return authorized output fields by default. Include `id` and
`revision` by default for record-based writes. Keep internal join keys private.

```ts
import { count, sum } from '@ta-sdk/db'
import { Contact } from '~/models/contact'

const dashboard = Contact
  .select('name', 'email')
  .with('deals', {
    select: ['title', 'amount'],
    where: { stage: 'open' },
    orderBy: { amount: 'desc' },
    limit: 5,
  })
  .aggregate({
    totalDeals: count('deals'),
    revenue: sum('deals.amount', { where: { stage: 'won' } }),
  })
  .list()
```

### 05 — Operations

**05.1 — Standard operations.** Compose immutable queries. Reads end in
`find`, `list`, `first`, `count` or `exists`. Writes use `create`, `update` or
`delete`. These return native Effects. Recovery adds `restore` and `forceDelete`.
Auditing adds `history`.

**05.2 — Missing records.** On no match, `find` and `first` fail with typed
`NotFound`. The corresponding results for `list`, `count` and `exists` are
`[]`, `0` and `false`.

**05.3 — Optional results.** Import `optional` from `@ta-sdk/core`. In
`Contact.find(id).pipe(optional)` it converts only `NotFound` to `null`.
Preserve all other failures and service requirements, including on custom Effects.

**05.4 — Pagination and streaming.** Bound `list()` by a configurable maximum.
Use cursor pagination by default with `paginate({ limit, after })` or select
numbered pages with `paginate({ page, limit })`. Use the ID to break ordering
ties. Return a native Effect Stream from `stream()` for incremental batch reads.
Apply the same scope and authorization checks across pages and batches.

**05.5 — Bulk writes.** Use `createMany(records)`, `.where(filter).updateMany(changes)`
and `.where(filter).deleteMany()`. Reject unfiltered updates and deletions unless
the caller selects `.all()` explicitly. Check scope, permissions, invariants,
revision and applicable audit rules for every affected record.

**05.6 — Bulk failures (locked).** Bulk creates, updates and deletes are atomic
by default. If any record fails, commit none of the changes. If the adapter
cannot guarantee atomicity for the whole request, reject it before writing.
Only an explicit `{ atomic: false }` permits partial success. Apply the same
per-record safeguards in both modes.

Verify with 100 contacts where only row 73 violates a unique constraint.
`Contact.createMany(contacts)` must leave the database unchanged.
`Contact.createMany(contacts, { atomic: false })` must create the other 99
and report the failure for row 73.

**05.7 — Bulk results (locked).** Return counts in `succeeded` and `failed`,
typed identifiers of successful writes in `ids` and typed failures in `errors`.
In partial mode, identify failed creates by their original input array index
and failed updates or deletes by record ID. Atomic failures use the Effect
error channel.

For the partial import above, expect 99 successes, 99 IDs and one failure.
Verify that `contacts[result.errors[0].index]` selects row 73, even when
the adapter processes the input in smaller batches.

**05.8 — Idempotency (locked).** Generate a key per logical write, including
bulk writes. Reuse it across SDK retries. A fresh submission gets a new key
unless the caller supplies one, as in
`Deal.create(data, { idempotencyKey: checkoutId })`.

Within the same tenant, actor, scope and operation, replay the original
outcome for the same key and payload, including partial bulk results. Reject
a changed payload with typed `IdempotencyConflict`. Different keys represent
independent writes. Recheck authorization before returning stored results.

Simulate a lost response after commit. A retry must return the original deal
ID and leave one deal. Revoke access and retry again. Deny the request without
disclosing the stored result or creating another deal.

**05.9 — Standalone model actions (locked).** Export a named operation with
`Deal.action()`. The Effect generator receives the current authorized record
and returns a proposed state change or a typed failure. Execute it through an
Alchemy Domain command with the same scope, revision, idempotency and audit
rules as generated writes. Keep server-managed fields protected from generic
client writes.

```ts
// actions/win-deal.ts
export const winDeal = Deal.action(function* (deal) {
  if (deal.stage !== 'open') {
    return yield* new DealNotOpen()
  }
  return { stage: 'won' }
})
```

Call `yield* winDeal(deal)` and use the same reference in `role(Deal.read, winDeal)`.
Exporting the action does not register it for clients. Verify that an authorized
call wins an open deal. A fresh call against the current revision of a closed
deal must fail with `DealNotOpen` and leave its state unchanged. The example
omits timestamps and events pending their design.

**05.10 — Action inputs (locked).** Use `Model.action(input, handler)` for
additional arguments. Accept an inline field map or a reusable Effect Schema.
Infer the caller's input, the handler's decoded argument and the Domain command
input from that declaration. Keep `Model.action(handler)` for record-only actions.

```ts
const discount = { percentage: number.min(0).max(100) }

export const discountDeal = Deal.action(
  discount,
  function* (deal, { percentage }) {
    return { amount: Math.round(deal.amount * (1 - percentage / 100)) }
  },
)
```

Equivalently, pass `Schema.Struct(discount)` as the first argument. Validate
before running the generator. Action inputs grant no generic field access.
Verify both forms with a deal worth 1,000. Calling
`yield* discountDeal(deal, { percentage: 10 })` should set the amount to 900.
A percentage of 101 must fail validation without changing the record or revision.

**05.11 — Action results (locked).** Return a patch from the handler for the
common case. The caller receives the updated record projected through the
authorized output schema, including its new revision. Use `reply(changes, result)`
when callers need a specific business result. Apply only the changes to the
record and return only the validated result to the caller.

```ts
// Inside discountDeal, after calculating the new amount
return reply({ amount }, { saved: deal.amount - amount, finalAmount: amount })
```

Use the native Domain reply for the committed outcome. Neither form may expose
private fields. For a discount from 1,000 to 900, verify the custom reply reports
100 saved and 900 final. Change the amount again and retry the original request.
Recheck access and replay the original reply without applying a second discount.

**05.12 — Custom reply schemas (locked).** Place `output(schema)` immediately
before the handler. The marker distinguishes a reply schema from input even
when the action takes no extra arguments. Accept a field map or native Effect
Schema. Infer the caller's result and check the handler's reply against it.

```ts
Deal.action(handler)
Deal.action(input, handler)
Deal.action(input, output({ saved: integer, finalAmount: integer }), handler)
Deal.action(output(DiscountResult), handler)
```

Without `output()`, keep the authorized record default. For the discount
example, verify that both schema forms infer the same result. Reject a reply
missing `saved` at type checking and validate untyped replies at runtime.
Keep private fields out of the public reply.

**05.13 — Custom queries (locked).** Export a standalone `query()` from an
application file when a read needs a reusable Alchemy Domain query contract.
A dashboard can span several models without belonging to any one of them.
Use ordinary Effect functions for internal logic that needs no such contract.

```ts
import { query } from '@ta-sdk/core'
import { Effect } from 'effect'
import { Contact } from '~/models/contact'
import { Deal } from '~/models/deal'

export const salesDashboard = query(function* () {
  return yield* Effect.all({
    contacts: Contact.count(),
    openDeals: Deal.where({ stage: 'open' }).count(),
  })
})
```

Use `query(handler)` or `query(input, handler)`. Either form accepts an
optional `output(schema)` immediately before the generator. Follow 05.10 and
05.12 for validation and inference. A query reads data without mutating it.
Enforce access on the query and scope each underlying read independently.
Exporting a query leaves it server-only until explicitly registered.

Verify that adding an open deal in Bandung leaves the Jakarta dashboard
unchanged. Deny the query after revoking its grant, even if the caller still
has access to each individual model.

**05.14 — Atomic multi-record writes (locked).** Declare participants with
`Model.ref` in a standalone `decision()`. A reference identifies a record and
its expected revision. The server resolves the authorized state. A full model
schema still describes record data. Each `.change()` proposes a patch without
writing it. Commit all changes in one Alchemy Domain decision or reject them all.

```ts
export const transferStock = decision(
  { from: Inventory.ref, to: Inventory.ref, quantity: integer.min(1) },
  function* ({ from, to, quantity }) {
    if (from.quantity < quantity) {
      return yield* new InsufficientStock()
    }
    return [
      from.change({ quantity: from.quantity - quantity }),
      to.change({ quantity: to.quantity + quantity }),
    ]
  },
)
```

The sketch shows the stock rule. The transfer must also require the same
workspace and product, distinct branches and permission at both ends. Derive
participant wiring, scope resolution and revision checks from the references.
Reject unsupported atomic execution before writing. Apply 05.8 to retries.

Start with 100 units in Jakarta and 50 in Bandung. Transfer 10 and replay the
same request. Expect 90 and 60. With a stale revision or a missing grant on
either side, both balances must remain unchanged.

**05.15 — Domain events (locked).** The SDK generates model events for
creation, updates, deletion and, on recoverable models, restoration. Apps
declare typed business events such as `DealWon` explicitly so consumers can
respond to business intent without comparing snapshots. Both use Alchemy
Domain. Event recording is independent of the `.auditable()` history feature.

Commit events and changes together. Associate each event with its participant.
Apply each state change once, even when both event categories describe it.
For the transfer in 05.14, verify one `StockSent` on the source and one
`StockReceived` on the destination. Replaying the same request adds no events.
Rebuilding from the events must produce 90 and 60 units. A rejected transfer
must record neither event and leave both balances unchanged.

**05.15.1 — Fluent event emission (locked).** Declare the payload with
`Model.event(fields)`. Chain `.emit(Event, payload)` on the participant's
`.change(patch)` to keep the event and its owner visible together. Use this
same form in a record action and on each participant in a decision.

```ts
export const DealWon = Deal.event({ amount: integer })

export const winDeal = Deal.action(function* (deal) {
  if (deal.stage !== 'open') {
    return yield* new DealNotOpen()
  }

  return deal
    .change({ stage: 'won' })
    .emit(DealWon, { amount: deal.amount })
})
```

This extends the example in 05.9. The chain stages the event for the same
commit as the patch. Verify that winning an open deal records one `DealWon`
on that deal with its amount. A rejected or replayed request adds no events.
For a change without a business event, keep the plain patch return.

**05.16 — Live queries (locked).** Use `.watch(id)` for one record and
`.watch()` for a collection. Both return native Effect Streams that emit an
initial authorized snapshot followed by updated snapshots. Keep `.list()`
for one read and `.stream()` for incremental processing of existing records.

```ts
const dealChanges = Deal.watch(id)
const openDeals = Deal.where({ stage: 'open' }).watch()
```

Only offer a watch when the SDK can establish a reliable change source.
Enforce scope and permissions on every delivery and recheck them on reconnect.
Verify that closing a Jakarta deal removes it from the open deals snapshot.
A Bandung deal must never appear. Revoke access while the data is unchanged
and verify that delivery stops and reconnecting cannot restore access.

**05.16.1 — Change sources (locked).** Infer dependencies from the root model,
relationship filters, loaded relationships, aggregates and nested selections.
Always track scope, membership and permissions. For custom queries, use
`.dependsOn(Contact, Deal)` to declare additional sources. Explicit declarations
can add dependencies but cannot remove inferred ones. Reject a watch when a
required source cannot reliably report changes. Keep one-time reads available.

```ts
const contacts = Contact
  .where({ deals: { stage: 'open' } })
  .with('company')
  .watch()
```

Verify that a company rename updates the loaded name and closing the last open
deal removes its contact, even when the contact itself never changes. Verify
that revoking membership stops delivery even with explicit dependencies.

**05.16.2 — Adaptive refresh (locked).** Keep the same `.watch()` snapshot
contract across adapters. Select a strategy from the query shape and verified
adapter capabilities. Use native Domain subscriptions or incremental updates
when they preserve the authorized result. Otherwise invalidate and rerun the
query on a reliable change signal. Reject watches without such a source.

If change history has a gap, recheck access and rebuild from an authoritative
snapshot before resuming delivery. Compare the result with a fresh authorized
read at the same committed revision. Test a deal leaving a filtered result,
a missed update on reconnect and permission revocation without a data write.

Evaluate Kyber as an optional PostgreSQL adapter. Verify Drizzle and Effect
compatibility, hosting requirements, reconnection and isolation. Exercise the
fallback on PostgreSQL without Kyber and on D1 with Domain invalidation.
Frontend integration, including TanStack DB, remains open.

**05.16.3 — Live query delivery (locked).** Send an authorized snapshot first.
Then send changes to the authorized result when the SDK can apply them to
the current revision. Otherwise send a fresh authorized snapshot. The SDK
reconstructs each snapshot before emitting it through `.watch()`. This saves
bandwidth without making callers maintain a local copy or configure delivery.
Defer a public `.changes()` API until a consumer needs individual changes.

For `Deal.where({ stage: 'open' }).watch()`, closing a deal should send only
its removal when possible. Verify that both delivery modes emit the same
ordered list. Drop one update and verify that the SDK rechecks access and
resynchronizes before emitting again. Never apply a change to a stale revision.

**05.16.4 — Missing records in live queries (locked).** An authorized
`Deal.watch(id)` emits `Deal | null`. Emit `null` if the record is missing
at subscription time or is later deleted. Keep watching while authorized
so callers see a creation or restoration without resubscribing. A one-time
`Deal.find(id)` still fails with `NotFound` when the record is missing.

Verify that creating, deleting and restoring an initially missing deal emits
`null → deal → null → deal` on one subscription. Revoke access while the deal
is deleted and verify that the SDK clears the cached result, ends the watch
and delivers nothing on restoration.

**05.16.5 — Subscription lifecycle (locked).** Use native Effect Stream
consumers for both record and collection watches. Running the stream starts
the subscription. Register cleanup in the stream scope so completion, failure
and interruption release the subscription without a separate SDK helper.

```ts
yield* Deal.watch(id).pipe(
  Stream.runForEach(deal => Console.log(deal)),
)
```

Run two consumers for the same deal. Interrupt one and update the deal.
Only the remaining consumer should receive the update. End the second
consumer and verify that no listeners remain. Repeat with a failing consumer.

#### 05.16.6 — Backpressure (locked)

Deliver the initial snapshot first.
Keep at most one pending snapshot per consumer. While the consumer is busy,
replace it with the latest authorized result. This bounds the queue and keeps `.watch()`
current. Apply all required changes in order or rebuild after a gap before
publishing the result. Access revocation immediately clears pending data and
ends the watch, even while the consumer is busy.

Pause a consumer at revision 1. Rename a deal at revision 2 and change its
amount at revision 3. Resume and verify that the next snapshot is revision 3
with both edits. Repeat with access revoked before resuming and verify that
the consumer receives no further snapshot.

#### SEC-05 — Revocation and stale data (locked)

Verify current authority for each protected operation, page, stream delivery
and replay. Recheck queued work before protected steps and external effects.
Bind cursors, cached results and pending deliveries to their verified stage,
actor, scope, query and applicable authorization and placement revisions.
Validate revisions against authoritative state. Keep short-lived leases
internal as a backstop. An unexpired lease never overrides revocation or
replaces a required check. Withhold protected data if verification fails.

Observe logout, session expiry and changes to membership, roles, field grants
and policy even without a data write. Stop affected deliveries, discard
buffered results and clear affected SDK caches across connected clients.
End subscriptions on loss of access. Reject stale cursors and resynchronize
after placement changes. Require fresh authorization before resuming.
Recheck the permitted output before returning an idempotent result. Never
repeat the committed write to regenerate a reply.

Pause a salary watch, revoke salary access and resume before lease expiry.
Verify no old field reaches either tab, a retry or a reconnect. Repeat with
session expiry and no record change. Simulate a missed invalidation and an
unavailable authority. Neither may disclose a stale result. Handling the
typed stream after partial field loss and offline storage remains open.

### Database adapters

**05.17 — Adapter selection (locked).** Select the database once in the
Alchemy stack. Supply the adapter as a native Effect Layer so the same
application can run against different databases without a second configuration
API. These proposed SDK names illustrate two alternative deployments.

```ts
// Cloudflare D1
const DatabaseLive = D1.layer(binding)
const Live = App.pipe(Layer.provide(DatabaseLive))
```

For PostgreSQL, replace only the adapter declaration with
`const DatabaseLive = Postgres.layer(connection)`. Keep portable models,
queries, actions and watches unchanged. Verify driver compatibility by
running the same scoped CRM read, write and watch against local D1 and
disposable PostgreSQL. Check that each rejects unsupported atomic operations
before writing.

**05.17.1 — Database capabilities (locked).** Derive required capabilities
from each operation. Express known requirements in the Effect environment
and provide them through the adapter Layer. Ordinary calls such as
`yield* Deal.create({ name: 'Acme' })` need no capability declarations.
This catches incompatible deployments early while keeping model code portable.

Validate dynamic configuration and driver limits at runtime. If a required
capability is missing, return a typed error identifying the operation,
adapter and missing capability before the first write. Preserve atomicity.

Verify that an operation requiring interactive transactions leaves an unmet
requirement with D1 alone and type-checks with a capable PostgreSQL Layer.
Select an incompatible driver dynamically and verify that both balances in
the stock transfer example stay unchanged when it cannot commit atomically.

**05.17.2 — Adapter packaging (locked).** Export built-in adapters from
subpaths of `@ta-sdk/db`. Keep models and shared query helpers at the root.
This gives developers one package to explore and one version to maintain.

```ts
import { model, text } from '@ta-sdk/db'
import { D1 } from '@ta-sdk/db/d1'
import { Postgres } from '@ta-sdk/db/postgres'
import { SQLite } from '@ta-sdk/db/sqlite'
```

Import only the selected adapter in the stack. Each entry point loads its
own driver. Third-party adapters can ship independently. Verify that a D1
app type-checks, bundles and starts without PostgreSQL or SQLite drivers.
Repeat for each adapter and check that root imports load no adapter drivers.

**05.17.3 — Driver selection (locked).** Use a compatible default driver for
each supported runtime. Accept an explicitly supported client when an app
needs its own pool or runtime integration. Keep that choice in the stack.
These signatures are illustrative pending driver compatibility tests.

```ts
Postgres.layer(connection)
Postgres.layer({ client: customClient })
```

Run the same scoped query through both paths and compare the results.
Verify that supplying a client skips default client creation. Reject an
unsupported client before writing and identify the incompatible driver.
See 05.17.4.5 for client ownership and shutdown.

**05.17.4 — Unified database placement (locked).** Use one Effect service
contract to resolve a logical database to a physical target. A single database
needs no routing configuration. The same contract supports named databases,
shared shards, dedicated workspace databases and a mix of those arrangements.
Keep placement in infrastructure so changing it leaves portable models and
business operations unchanged.

Alchemy provisions declared resources and bindings. The SDK resolves a target
from trusted configuration and verified scope, then supplies the adapter via
Effect. Model scope still defines ownership and permissions still govern access.
Reject missing or unavailable placements without falling back to another target.
Creating resources at runtime depends on provider support.

For a CRM, keep identity shared. Place two workspaces on one CRM shard and
a third on a dedicated database. Run the same `Contact.list()` and watch for
each workspace concurrently. Verify the selected targets, isolated results
and branch permissions. Repeat with separate SQLite files. Remove one mapping
and verify that its requests fail before reading or writing CRM data.

See 05.17.4.8 for tenant moves. Placement alone cannot guarantee atomic
writes across databases. Apply 05.17.1 before writing.

**05.17.4.1 — Model association (locked).** Assign models to a logical
database in the stack. The `models` property accepts a TypeScript module
namespace or an explicit list of model references. This keeps the database
choice out of model definitions and leaves native Effect Layers intact.

```ts
import * as CRM from '~/crm/models'

const crm = { models: CRM, database: Postgres.layer(connection) }
// To select a subset, use models: [CRM.Contact, CRM.Deal].
```

**SEC-01 — Model placement (locked).** With one logical database, assign
all registered persistent models automatically. With multiple logical
databases, require exactly one explicit assignment per registered persistent
model, including those assigned to `default`. Count shards as one logical
database. Validate against the registered models independently of the
assignment lists before schema generation and startup. Reject unknown models
at runtime. A default database never catches omissions.

Omit a registered Contact from CRM exports. Expect a diagnostic naming
Contact and the configuration file, no generated SQL and no traffic to
default. If two databases claim Contact, report both names and stop. Verify
that a namespace and a list of the same models route reads and writes
identically. A missing shard for an assigned model must never redirect
the operation to the default database.

**05.17.4.2 — Composable placement (locked).** Use `Database.named()` to
associate models with a database. Keep `models` beside `database` so a direct
adapter Layer, `Database.shard()` or `Database.isolate()` can serve the same
models. Sharding shares targets across workspaces. Isolation supplies a
dedicated target per workspace.

```ts
const crm = Database.shard({
  by: workspace,
  shards: {
    singapore: LibSQL.layer(singapore),
    tokyo: LibSQL.layer(tokyo),
  },
})

export const DatabaseLive = Database.named({
  default: { models: Identity, database: Postgres.layer(primary) },
  crm: { models: CRM, database: crm },
  flags: { models: Flags, database: D1.layer(flags) },
})
```

The driver bindings are illustrative. Verify that replacing only the CRM
strategy with a dedicated database per workspace preserves model assignments
and leaves flag queries on D1. Test each configuration with separate fixtures.

**05.17.4.3 — Shard allocation (locked).** During provisioning, choose one
eligible shard automatically. Persist the assignment in a shared directory
keyed by stage, logical database and workspace ID. Concurrent retries must
agree on one placement. Resolve it on every operation. Only an explicit
migration may move the workspace.

An optional allocation rule can nominate one shard or a set of candidates.
Intersect those candidates with the permitted shards. When a workspace
requires a region, use trusted configuration or Alchemy metadata verified
for that provider and resource. A shard name, deployment hint or caller IP
cannot establish database residency. Exclude unverified targets when a
region is required. Fail provisioning if no eligible shard remains.

For example, given `asia1`, `asia2` and `europe1`, an Asia rule may return
`['asia1', 'asia2']`. Verify that concurrent provisioning records one eligible
shard, adding `asia3` leaves the assignment unchanged and a failed lookup
never triggers reallocation. With no verified Asian target, expect no
placement. Verify metadata support per provider before enabling inference.

**05.17.4.3.1 — Default allocation (locked).** Choose the eligible shard
with the fewest assigned workspaces for this stage and logical database.
Count each workspace once across all its models. Use the placement directory
so allocation needs no provider metrics. Counts measure assignments only.

Coordinate selection and reservation so concurrent allocations account for
pending placements. With 150, 100 and 50 workspaces on three eligible shards,
assign the next workspace to the third. Exclude that shard and verify that
the second wins instead. Retrying a reservation must not increase its count.

**05.17.4.3.2 — Shard capacity (locked).** Accept optional maximums on
workspace assignments and record counts per shard. Use typed references so
renaming a model preserves its rule. Omit minimums.

```ts
const crm = Database.shard({
  by: workspace,
  shards,
  capacity: [
    limit(workspace, 500),
    limit(Contact, 5_000_000),
    limit(Deal, 1_000_000),
  ],
})
```

Exclude a shard at or above any limit before choosing the least assigned
candidate. If all eligible shards are full, apply 05.17.4.4. By default,
return a typed capacity error without reserving a placement. Limits govern new placements
only. Existing workspaces keep their assignments and ordinary write rules.
Maintain counters incrementally and reconcile them against stored data.

Verify that a shard with 10 workspaces and exactly five million contacts
loses to an eligible shard with 50 workspaces. Allow an existing customer
to add a contact. With 499 assignments, two concurrent requests for the last
slot must produce at most one new reservation.

**05.17.4.4 — Dynamic provisioning (locked).** Use preprovisioned databases
by default. An explicit `provision` declaration selects a runtime capability
supplied through Alchemy. This keeps infrastructure costs under app control.
For shared shards, expand only when capacity exhausts the eligible pool.
For isolation, provision one dedicated database per workspace. The provider
must support runtime creation and access in the selected stage and region.

```ts
Database.shard({ by: workspace, shards, capacity, provision: tursoBinding })
Database.isolate({ by: workspace, provision: tursoBinding })
Database.isolate({ by: workspace, provision: sqliteStorageBinding })
```

These bindings are illustrative. Verify Alchemy support before offering
each provisioning mode. Enforce resource limits across
concurrent requests. Create the database, apply migrations and verify readiness
before activating its placement. Retry idempotently. A failed lookup for an
existing workspace must never trigger provisioning.

Test a full pool with provisioning disabled and at the resource limit.
Both cases must return a capacity error and create nothing. With room to
expand, interrupt after creation and retry. Expect one database and no traffic
until migrations and readiness checks pass. Verify that two isolated SQLite
workspaces get distinct files on persistent storage.

**05.17.4.5 — Pooling and ownership (locked).** Let each adapter use the
driver or provider's pooling facilities. Acquire resources lazily. Bound
reuse across dynamic targets where the runtime supports it. Offer optional
pool tuning only on adapters that support it. Avoid a second SDK pool.
Provision managed connection pools through Alchemy.

Use native Effect scopes to release borrowed connections after use and
close SDK-created clients when their owning scope ends. Close SDK-created
pools at application shutdown. The app owns clients it supplies through
`Postgres.layer({ client })`. The provider owns its runtime bindings.
Releasing resources must never delete a persistent database.

Interrupt a query and verify safe release under SEC-03. Close the
Layer scope twice and verify each SDK-owned client closes once. Run a query
on the supplied client after shutdown. Exercise more workspace databases
than the reuse limit and verify that active leases survive idle eviction.

**SEC-03 — Connection isolation (locked).** Keep verified identity and
scope in request-local Effect services. Derive authorization for every
operation. Avoid persistent request state on connections. When database
policies require context, use transaction-local settings where supported.

Reuse connections only within the same stage, physical target, credential
identity and privilege boundary. Use separate least-privilege Alchemy
bindings for application traffic, migrations and provisioning.

On success, failure or interruption, finish or roll back the transaction,
clear request-specific settings and roles, and verify a clean state before
reuse. Discard an unsafe connection through the adapter. Reject shared use
when isolation cannot be guaranteed, including for supplied clients. The
app retains ownership of its client and pool.

With a pool of one, interrupt an administrator in workspace A. Run a viewer
query in B and check the active role and visible rows. Force cleanup to
fail and verify that B never receives the contaminated connection.

**05.17.4.6 — Cross-database relationships (locked).** Keep relationship
declarations independent of placement. Resolve each side through the verified
request scope. Choose a local query or batched reads across targets. Allow
explicit strategy overrides when needed. Defer override syntax until a
concrete use case requires it.

```ts
const Contact = model({ owner: belongsTo(User) }).scope(workspace)
const contacts = yield* Contact.with('owner').list()
```

For contacts in Turso and users in PlanetScale, collect distinct owner IDs,
batch reads within driver limits and attach only authorized results. Check
scope, visibility and field permissions at every hop. Enforce logical
references without assuming a physical foreign key across databases.

Preserve filtering before pagination, aggregate semantics and watch
dependencies. Return a typed error if a plan cannot meet those guarantees
or a required target fails. Never silently return partial results.

Compare the same query before and after splitting the models across stores.
With 100 contacts and 12 distinct owners, verify equivalent authorized
results and batched owner reads. Include a hidden owner, a relationship
filter that changes the first page and an unavailable owner database.

**05.17.4.7 — Cross-database transactions (locked).** A `decision()` keeps
the atomic guarantee in 05.14 across placements. Resolve all participants
and verify that one atomic commit covers their changes and events. If the
targets cannot commit together, return a typed error before the first write.
Identify the operation and incompatible targets. Never substitute a workflow.

Choose a durable workflow explicitly when intermediate states are acceptable.
Use Alchemy for the infrastructure. Persist progress, retry steps idempotently
and expose terminal failures. Run only compensation the app declares.
Event consumers react after commit under 05.15. Workflow syntax remains open.

Test a deal in Turso and an invoice in PlanetScale without a shared atomic
commit. The decision must leave both stores unchanged and emit no events.
For an explicit workflow, interrupt after issuing the invoice but before
recording step completion. Retry and verify one invoice and no duplicate
effects. A permanent failure must never reopen the deal without an explicit
compensation rule.

**05.17.4.8 — Tenant migration and rebalancing (locked).** Recommend moves
to relieve shard pressure. Recommendations and plans are read-only. Only an
explicitly authorized move may change an existing placement.

Before execution, show the source, destination, compatibility checks,
expected interruption and recovery plan. Choose online migration when
verified snapshot and change capture support allow it. Otherwise plan an
offline move with writes paused. Honor an explicit mode. Reject unsupported
online requests before copying data. Require a new plan if conditions change.

Use Alchemy for infrastructure and a durable workflow for the move. Copy
only the selected tenant. For online moves, replay changes since the snapshot.
Fence source writes, drain pending changes and reconcile before switching
placement atomically against the expected revision. Reject stale writers.
Reauthorize subscriptions and resync from the destination. After destination
writes, reconcile those changes before any switch back.

Rehearse moving Acme from a shared shard to a dedicated database. Verify
that recommendations leave both tenants untouched and moving Acme leaves
its neighbor in place. Interrupt and resume the copy. Check IDs, ownership,
relationships, revisions, retained history, events, idempotency receipts
and pending deliveries. Verify no lost writes or duplicate business effects.

### 05.18 — Schema and migrations

**05.18.1 — Schema generation (locked).** Derive inspectable Drizzle schemas
from application models and the dialects selected in the Alchemy stack.
Refresh them automatically when development, migration or verification
commands need them. Developers maintain models and can inspect the generated
TypeScript with native tooling without running a separate generation step.

For example, a project targeting PostgreSQL and SQLite could generate
`.ta/generated/postgres/schema.ts` and `.ta/generated/sqlite/schema.ts`.
These files are disposable. Keep reviewed SQL migrations and the metadata
required to reproduce migration history under version control separately.
Regenerating schemas must never rewrite migration history or apply SQL.

Delete the generated directory in a fixture and regenerate twice. Expect
identical output for identical inputs. Check that a workspace-scoped unique
email produces a scoped constraint in both dialects. Change the model and
verify that the next inspection reflects it without changing the database
or committed migrations.

**05.18.2 — Migration generation (locked).** During `ta dev`, automatically
sync eligible changes only to an isolated local development database.
Keep a disposable SQL draft per target under `.ta/migrations/`. Use Drizzle
Kit to compare the latest finalized schema snapshot with the current models.
Local synchronization must never advance that baseline. Require explicit
review for destructive changes and ask about ambiguous renames before applying.

Use `ta migrate diff` to inspect the draft and `ta migrate status` to see
pending and applied changes. Both commands leave databases unchanged.
Use `ta migrate generate` to finalize the consolidated SQL and snapshot
under version control. Preserve finalized history. CI must reject model
changes that require a missing migration. Alchemy deployments to staging
and production apply only reviewed, committed migrations.

Add an optional phone field and edit it twice during development. Verify
that the draft still shows the net change after local sync. Generate one
migration, confirm the diff is empty and replay it on a clean database at
the previous snapshot. Compare both schemas. Verify that a draft alone
cannot pass CI or reach staging.

**05.18.3 — Migration safety (locked).** Classify the actual SQL for each
target using its capabilities, existing data and expected locks. Only sync
verified safe changes automatically in isolated development. If safety is
unknown, stop and show the unresolved check. Require explicit intent for
ambiguous renames and conversions. Validate uniqueness and required values
against existing rows. Require a backfill where necessary. Destructive
steps require explicit authorization.

Offer phased migrations when the target supports them and availability
requires it. For a rename, add the replacement, keep old and new application
versions compatible, backfill and reconcile concurrent changes, then switch
reads and writes. Verify that old consumers have drained before separately
authorizing removal. Keep the exact intent and workflow syntax open.

Rehearse with populated fixtures. An ambiguous rename must leave both schema
and data unchanged. Interrupt and resume a backfill with concurrent writes.
Verify equivalent values, retained access rules and no dropped column while
an old reader remains. Stage deployments still use 05.18.2.

### Files and conventions

Use `~/` for app-root imports by default, including nested paths such as
`~/rules/workspace`. Keep scoped package imports such as `@ta-sdk/db` unchanged.

When a model grows, split it into `models/contact/` and preserve its public exports through `index.ts`. Keep `Domain` for native Alchemy Domain concepts and imports such as `@alchemy.run/domain`. The planned generator is `ta make:model Contact`.

Accept model names case-insensitively in the CLI. Use singular camelCase for the
canonical key (`salesLead`), kebab-case for generated files and directories
(`models/sales-lead.ts` or `models/sales-lead/index.ts`) and PascalCase for the
exported model (`SalesLead.create`). Keep import paths exact. See
[model name resolution](https://github.com/thoriqakbar0/ta-sdk/blob/64d14ae7d4a9b7945f35d85ea1027d42c7a001f5/docs/planning/cli.md#model-name-resolution).

For [personal records](https://github.com/thoriqakbar0/ta-sdk/blob/64d14ae7d4a9b7945f35d85ea1027d42c7a001f5/docs/planning/database.md#smallest-personal-model),
omit the scope to use the authenticated owner. A workspace model declares its scope
once. Every field is
[private by default](https://github.com/thoriqakbar0/ta-sdk/blob/64d14ae7d4a9b7945f35d85ea1027d42c7a001f5/docs/planning/database.md#field-access).
Use `.readonly()` for authorized reads or `.editable()` for authorized reads and
writes. Operations can narrow these permissions. A new column cannot silently change a
client contract. Use the same scoped operation from UI, CLI, Admin or a job, with the
caller's own credentials.

Treat a change of database engine as a [populated migration](https://github.com/thoriqakbar0/ta-sdk/blob/64d14ae7d4a9b7945f35d85ea1027d42c7a001f5/docs/planning/database.md#moving-a-populated-app). Check compatibility, copy and reconcile separately from deploying a new binding. A portable operation must retain its types and behavior across verified adapters.

## Batteries and extension points

Distribute batteries as independently installable scoped packages. First-party packages use `@ta-sdk/*`. Third-party packages such as `@acme/referrals` use the same extension contract. The default app template selects batteries, while core stays independent of them.

**Packages own reusable mechanisms. Apps own business decisions.** A battery can
generate editable models, rules, migrations, UI, Admin registration and tests. Use
singular filenames in `models/` and `rules/`. A generated rule is the single place to
change a product permission. Roles reference typed model permissions.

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
import { role } from '@ta-sdk/tenancy'
import { Document } from '~/models/document'

export const viewer = role(Document.read)
export const editor = role(Document.read, Document.create)
```

```ts
// models/document.ts
import { api } from '@ta-sdk/core'
import { model, text } from '@ta-sdk/db'
import { workspace } from '@ta-sdk/tenancy'

export const Document = model({
  title: text.editable(),
}).scope(workspace)

export const documents = api({
  list: Document.list,
  create: Document.create,
})
```

The starter binds the app's permission map to the membership lookup once. Scope selects
the records, typed role grants determine access, and `api()` selects client-callable
operations. Registering an operation grants no permission. Deny an operation without a
matching grant. Workspace roles confer no implicit billing or operator rights.

### SEC-06.1 — Unified identity and explicit delegation (locked)

Resolve every authenticated entry point to a verified user or service actor.
Better Auth establishes human identity. Alchemy supplies infrastructure
credentials. Propagate verified identity through request-local Effect services.
Operator access requires a separate grant. The proposed `yield* CurrentActor`
returns the effective actor. Keep the authenticated executor available for
authorization and audit.

For direct calls the actor and executor coincide. Acting for someone else
requires an explicit, scoped, expiring and revocable delegation. Permit only
the intersection of the actor's current grants, the executor's capabilities
and the delegation. Bind the grant to both identities and the intended scope.
Record both identities and the delegation reference in audit and retry
context. Recheck all three sources of authority on resume and before replay.
Never fall back to the executor's broader grants.

Give a CRM assistant permission to create and read contacts. Delegate only
Sarah's read access in Acme. Verify that reading succeeds, creating fails,
and switching to another workspace fails. Revoke the delegation while a job
waits. Verify no result is delivered and both identities remain traceable.

### SEC-06.2 — Session lifecycle (locked)

Use Better Auth for human sessions. Supply secure defaults, a stricter
profile and explicit overrides. Select the applicable restrictions on the
server from the verified user, operator context and requested operation.
Validate supplied Better Auth configurations before serving protected
requests. Reject settings that bypass mandatory safeguards. See SEC-06.2.1
for the profiles. Configuration syntax remains open.

Enforce idle and absolute deadlines independently. Background polling and
live updates never count as human activity. Rolling renewal cannot extend
the absolute deadline or establish fresh authentication. Require recent
authentication for sensitive operations and renew the session identifier
on elevation. Keep operation permissions and SEC-04 approvals independent.

On logout, expiry or account disablement, invalidate affected sessions
and apply SEC-05 even when a client has cached credentials. Withhold
protected operations if current session authority cannot be established.
Verify with a controlled clock that a busy watch expires while idle, an
active user reaches the absolute deadline and a renewed session cannot
authorize a sensitive action with stale authentication.

#### SEC-06.2.1 — Human session timeouts (locked)

Use `balanced` by default. Offer `strict` and explicit opt-in `extended`.
Each cell lists idle timeout, absolute lifetime and authentication freshness
for sensitive actions, in that order.

| Profile | User | Admin | Elevated operator |
| --- | --- | --- | --- |
| balanced | 1 h / 24 h / 15 min | 15 min / 8 h / 5 min | 5 min / 30 min / 5 min |
| strict | 15 min / 8 h / 5 min | 5 min / 4 h / 5 min | 2 min / 15 min / per action |
| extended | 7 d / 30 d / 30 min | 15 min / 8 h / 5 min | 5 min / 30 min / 5 min |

Apply the stricter applicable limits on the server. Extended sessions only
relax ordinary user limits. Only deliberate user activity resets idle time.
Measure freshness from verified authentication. Expired freshness requires
reauthentication for sensitive actions while ordinary access may continue.
End the session when either the idle or absolute deadline arrives.

With a controlled clock, verify that a balanced user signed in at 09:00
can still read at 09:16 but must reauthenticate to export sensitive data.
With only background updates, a separate 09:00 session expires at 10:00.
Verify that extended never lengthens admin access and strict elevation
requires fresh authentication for each sensitive action.

#### SEC-06.2.2 — Session storage and cookie caching (locked)

Store sessions in the existing identity database by default. Resolve the
session before choosing a workspace shard. Apps can opt into a dedicated
server-side store through Better Auth and an Alchemy binding. Use native
configuration without requiring another SDK storage abstraction.

Keep the opaque session token cookie. Disable session-data cookie caching
by default. Protected requests require current server-side authority under
SEC-05. Reject configurations that can revive revoked sessions through stale
cookies or storage fallback. Isolate stores by stage and keep tokens out of
logs and analytics.

Test both storage modes. Revoke a session and retry with the original
cookie. Expect denial before tenant routing, even with a stale secondary
copy. Simulate an authority outage and verify no protected data is returned.

#### SEC-06.2.3 — Devices and concurrent sessions (locked)

Use Better Auth to list active human sessions, identify the current session
and revoke one, all others or all sessions. Verify ownership on the server.
Expose only safe management references in SDK listings. Never return reusable
credentials. Device labels are informational. Avoid invasive fingerprinting
and collect approximate location only by opt-in.

Allow concurrent sessions without a hard count limit by default. Apps may
configure an account-wide maximum. Count distinct active sessions across
devices, excluding service identities. Enforce admission atomically and
reject unsupported configurations. The policy at the limit remains open.

Verify that two tabs sharing a session count once and a second browser
counts separately. Race two sign-ins for one remaining slot and verify the
cap holds. Reject another user's management reference without revoking
anything. Apply SEC-05 to every revoked session.

#### SEC-06.2.4 — Logout and revocation (locked)

Use Better Auth for session revocation. Ordinary logout ends the current
session. Users may end a selected session, all others or all sessions.
After a freshly authenticated password change, revoke other sessions and
rotate the current session. Password recovery, account disablement and
confirmed compromise revoke all sessions. Require secure recovery after
confirmed compromise.

Losing workspace or branch access revokes only the affected grants. On a
role downgrade, remove elevated access and reevaluate permissions. Apply
SEC-05 to every affected session and subscription. Profiles may tighten
these defaults. Defer individual policy syntax.

Invalidate server authority, clear affected cookies and SDK state, notify
connected clients and audit the outcome without credentials. If the server
is unreachable, clear accessible local state and report revocation as
unconfirmed. Never claim remote success from local cleanup alone.

Test a password change from one of three sessions. Only the rotated session
should work. After recovery, none of the previous credentials should work.
Remove access to Acme and verify that an independent workspace remains
accessible. Disconnect during logout and verify the unconfirmed outcome.

### SEC-06.3 — CLI authentication (locked)

Authenticate on demand through the authority that owns the resource.
No SDK account, universal login or hosted SDK service is required. Local
generation and offline inspection work without remote credentials.
Application operators authenticate through the application's identity
provider and need explicit operator permissions. Alchemy manages access
to infrastructure through its providers. Neither grants the other.

When application login is needed, use the system browser with authorization
code flow and PKCE. Offer supported device authorization explicitly or
when a local callback is unavailable. Verify the login transaction and
intended application. Show requested access before device approval. Never
switch flows to bypass denial. Both paths resolve a human actor.

Use explicit workload identities for CI and scoped delegation for agents
acting on behalf of users. Noninteractive commands must never silently
borrow a developer's session or launch a browser. Apply SEC-04, SEC-05
and SEC-11 across all paths.

Verify local inspection works signed out. Reject expired device codes,
mismatched callbacks and infrastructure operations authorized only by an
application login. Run CI without a workload identity on a signed-in
developer's machine and expect remote management to fail.

### SEC-06.3.1 — Credential ownership and resolution (locked)

Each authority owns credential storage, renewal and revocation. Resolve
access through its supported mechanism for the intended actor, resource
and stage. Use Alchemy for infrastructure. Keep credentials out of a
shared SDK vault. If access is ambiguous, denied or revoked, stop without
silently switching identities or providers.

Record redacted outcomes by default under SEC-11. For example, a deploy
records the actor, executor, authority, stage, operation and result. Use
only non-secret references for correlation. Never copy tokens into events.

Integrate supported provider security feeds to detect activity outside
the SDK. Verify event provenance and scope before acting. Correlate
duplicate reports without repeating containment. Report unavailable or
stale coverage independently of SDK activity. Provider visibility does
not grant authority to rotate credentials.

Verify a revoked deployment credential fails despite another signed-in
account. Expect one redacted denial under the original identity. Replay a
verified provider report and expect no duplicate containment.

### SEC-06.3.2 — CLI target selection and temporary scope (locked)

Infer one unambiguous application from the project. Default local work to
development and reject production resources regardless of their labels.
Use native Alchemy stages. Require explicit remote stage selection and a
workspace for tenant-scoped remote operations. Require a branch when the
operation needs one. Resolve databases from trusted bindings and shards
from current placement. Restrict placement overrides to authorized admins.

Accept explicit targets per command or through an optional temporary shell
or single invocation. Keep selections local to that scope. Never change a
global default or carry authority in a selection. Reject ambiguous targets,
conflicting scope and command arguments, and invalid application, workspace
or branch combinations. Avoid disclosing inaccessible tenants. Record
repeated unauthorized targeting under SEC-11.

For example, inspect Acme in staging without naming its shard. Verify a
parallel Globex scope stays independent and exiting either leaves no saved
selection. Require an explicit verified production target for mutations
even inside a scope. Recheck authority and apply SEC-04. A changed placement
invalidates the approved plan. CLI syntax remains illustrative.

### SEC-06.3.3 — Noninteractive CLI boundary (locked)

The caller manages coding agents, their processes and their sandboxes.
The SDK authorizes its own operations under SEC-06.1 and SEC-06.3. Use
the same checks for scripts, CI and coding tools. No agent launcher or
agent-specific permission system is required. Test that a script can
inspect local schemas but cannot use a developer login for remote access.

### Cloudflare secret bindings

Use Cloudflare bindings for server-side application secrets. Declare
the binding through Alchemy and scope it to the intended stage and Worker.
Keep management authority separate from access to a bound value. Never
expose values in CLI output, client bundles or incident records. Verify a
missing binding stops the dependent operation without reading a different
stage's secret. The default binding type and application API remain open.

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

export const Branch = model({ name: text.editable() }).scope(workspace)
export const Product = model({ name: text.editable() }).scope(workspace)

export const Inventory = model({
  product: belongsTo(Product),
  quantity: integer.default(0).readonly(),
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

## Testing roadmap

**Locked direction.** Ship `@ta-sdk/testing` as a first-party package. Default
model integration tests to an isolated real database. Keep production Domain
handlers, Drizzle queries and authorization rules in the test execution path.
The following milestones describe planned work. Helper names are illustrative.

1. **Isolation.** Provide a fresh migrated database through an Effect Layer.
   Start with in-memory SQLite for portable cases. Verify that parallel tests
   cannot observe each other's fixtures and that failed tests release resources.

2. **Fixtures and identity.** Support model factories for one or many records.
   Supply a verified test actor and selected scope through
   the actor and branch helpers. Check membership and grants.
   Prove that switching branches cannot bypass authorization.

3. **Unit tests.** Use `@effect/vitest`, native `Layer.mock()` for isolated
   services and `TestClock` for deterministic time. Avoid a custom SQL emulator.

4. **Adapter verification.** Run real migrations and the same contract tests on
   local D1 and disposable PostgreSQL. Cover scoped uniqueness, stale revisions,
   per-parent limits, aggregates, recovery, audit history and bulk failures.
   Verify adapter-specific atomicity before claiming support.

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
