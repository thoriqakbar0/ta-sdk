# ta-sdk product specification

**Working spec · December 2026.** This document defines the product target. The [implementation inventory](https://github.com/thoriqakbar0/ta-sdk/blob/64d14ae7d4a9b7945f35d85ea1027d42c7a001f5/docs/planning/README.md#what-works-today) distinguishes working code from design sketches.

## Product

ta-sdk is a TypeScript SDK and verification harness for building SaaS apps on
Alchemy Domain. A developer or coding agent should be able to start from a clean
checkout, trace a user action to its data and infrastructure, change one business
rule, and prove the change without losing existing customer data.

The reference product is a [multi-tenant CRM](https://github.com/thoriqakbar0/ta-sdk/blob/64d14ae7d4a9b7945f35d85ea1027d42c7a001f5/docs/planning/crm.md). It exercises contacts, deals, permissions, paid limits, live updates, imports and scheduled follow-ups. Validate reusable patterns against a second product before making them core conventions.

## Convention over configuration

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

### API decision criteria

Compare alternatives against the same ten criteria, in order of discussion.
Use the same example and failure case for each alternative.

1. Correctness
2. Native compatibility
3. Readability
4. Minimalism
5. Type safety
6. Composability
7. Performance
8. Extensibility
9. Agent experience
10. Convention over configuration

For criterion 10, show what the SDK derives from existing declarations,
what the developer must decide and how to inspect or override a default.
For example, a typed inventory reference can identify a transfer participant.
The developer still specifies the quantity and the business rule for a
shortfall. Reject ambiguous input before writing.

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

**05.15 — Open.** How should developers declare and emit domain events?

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
