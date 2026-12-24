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

### Predictable by reading (locked)

**ta-sdk helps people and agents build a theory of mind of an app.** After
reading one declaration, a reader should predict who may run an operation, what
it changes, how it fails and what stays hidden. Every API follows these rules:

- Keep an operation's permission, input, rule and failures in its declaration,
  or name them there.
- Make derived behavior visible. `inspect(Contact)` and `ta inspect` report it
  from the running definition, as text for people and as data for agents. Never
  keep a handwritten copy.
- Say in each error what was expected and what to do next, without private data.
- Treat a reader's wrong prediction as a design bug. Fix the design first, the
  name next and the documentation last.

Give a fresh reader only the public code of a sample app and ask what happens in
concrete cases. Run the same cases and compare the answers.

### DECL-01 — Object-first operation declarations (locked)

Use one options object as the canonical shape for actions, queries,
decisions, jobs and workflows. Name the applicable inputs, outputs,
requirements and behavior together so adding a rule leaves callers
unchanged. Preserve typed instance calls, authorization, explicit client
registration and native Effect composition. See DECL-02 for handler forms.
See DECL-03.1 for inputs and DECL-03.2 for outputs. DECL-04 reviews
consistency across operation kinds.

Try a CRM discount and a leave request. Add an approval rule to each
without changing callers. Check whether the handler stays readable and
whether an agent can locate the input, policy and result in one place.
Try a dashboard query returning an Effect directly and a stock transfer
with a typed failure. Keep atomicity in the decision contract. See 05.9.1
for model binding and DECL-02 for handlers.

### DECL-02 — Static, pure and Effect handlers (locked)

Choose exactly one handler for each operation. Use `set` for a static
record patch, direct field mapping (DECL-03.1) or a synchronous pure
function computing a patch from the record and optional input. Only record
mutations support `set`. Use `run` for a function returning a native Effect or
a generator method yielding Effects. Preserve typed failures and
service requirements. Queries, jobs,
decisions and workflows use `run` with their own result contracts.

```ts
const actions = {
  archive: { set: { archived: true } },
  increment: { set: article => ({ views: article.views + 1 }) },
  publish: { run: publishArticle },
  review: {
    *run(article) {
      yield* validateArticle(article)
      return { reviewed: true }
    },
  },
}
```

Keep common changes readable without requiring generator syntax. Normalize
all forms through Effect and the operation's existing execution rules.
Handler choice never bypasses approval, authorization or revision checks.
Defer direct async handlers. Adapt Promise dependencies inside Effect.

Verify equivalent static, computed, Effect and generator patches produce
the same authorized result. Reject both keys together, a missing handler,
an effectful return from `set` and a query with `set`. A typed failure
must leave the record and its revision unchanged.

### DECL-03.1 — Input declarations and inference (locked)

For direct record updates, `set: ['title']` selects the accepted input,
reuses the model field's type and validation, and maps the decoded value
to that field. This avoids duplicating constraints and identity callbacks.
For a transformation, use `input: ['title']` to reuse the field contract
with a computed `set` or an Effect handler. Field lists require a model.

```ts
const actions = {
  rename: { set: ['title'] },
  edit: { set: ['title', 'content'] },
  normalize: {
    input: ['title'],
    set: (_, { title }) => ({ title: title.trim() }),
  },
}
```

Accept explicit inline field maps, reusable declarations and native Effect
Schema under `input`. Derive caller types, decoded handler arguments and
Domain command input from one declaration. Validate the resulting patch
against the model even when a custom input schema differs.

Reject unknown fields and unselected input keys at the request boundary.
Field selection never grants write permission. Verify a 200-character
title succeeds and 201 fails under a 200-character limit. Reject an extra
`published` key on rename, including untyped requests. Failures must leave
both the record and its revision unchanged.

### DECL-03.2 — Output declarations and result inference (locked)

Omit `output` to use the operation's default. Record mutations return the
updated record through the authorized projection, including its revision.
Reuse the model contract to avoid duplicating schemas. Select fewer fields
with a field list. Selection never expands read access.

```ts
const actions = {
  rename: { set: ['title'] },
  publish: { set: { published: true }, output: ['id', 'published'] },
  archive: { set: { archived: true }, output: false },
}
```

Declare a custom result with an inline field map, reusable schema or native
Effect Schema. For record mutations use `reply(changes, result)` to separate
the committed patch from the returned value. Infer and validate the result.
Use `output: false` for a successful void result. Preserve typed failures,
pending approval state and audit evidence independently of the payload.

For other operations retain their own result semantics. Derive a runtime
contract for exposed or durable results where possible. Require an explicit
schema when safe derivation is unavailable. Static inference alone cannot
validate external data.

Verify rename returns the authorized record, publish omits content even
when readable, and archive commits without returning a business payload.
Check typed and untyped callers, including a forbidden field selection.
Recheck access before replaying any saved result.

### DECL-03.3 — Named operation references (locked)

Derive typed references directly on the model for built-in operations
and custom actions. Use the declared action key so roles, capabilities
and explicit API registration refer to the same operation without a
second name or registry. Invoke a record action on an authorized instance.

```ts
const { publish: publishArticle } = Article
const Editor = role(Article.read, Article.publish)
const Articles = api('Articles', [expose(Article, ['publish'])])

yield* article.publish()
```

Ordinary TypeScript destructuring, aliases and re-exports preserve the
reference, including its model, operation identity, input and output.
Standalone named operations serve as their own references. A reference
grants no permission and creates no endpoint. Reject collisions with
existing model members at declaration time and name the conflicting key.

Verify that the alias and `Article.publish` identify the same command.
Register only publish and confirm rename stays private. Deny an unauthorized
call through either name. Reject a custom action shadowing `Article.find`.

### DECL-03.4 — Type errors and diagnostics (locked)

Keep native TypeScript checking and inference. Add targeted type hints
where generic errors obscure the offending field, handler or contribution.
Require no compiler fork, editor plugin or manual setup. Check declarations
at registration too, including untyped inputs. Report problems at the
earliest reliable point. Keep runtime validation and typed failures intact.

Share SDK diagnostics across automatic development checks in `ta dev`,
human-readable `ta check` and machine-readable `ta check --json` for agents
and CI. Run local declaration checks without starting the application or
requiring deployment credentials. Return a failing exit code for errors.
Give each SDK diagnostic a stable code, severity, affected declaration,
cause and corrective action. Include source locations and related origins
when available. Preserve native compiler diagnostics without depending on
their wording. Redact sensitive data in every format under SEC-07.2.4.

Verify a misspelled field and duplicate action in imported contributions.
Check both mistakes appear together, identify the offending members and
suggest a correction. Match SDK codes across text and JSON. Repeat with
an untyped duplicate, then fix both issues and verify a clean run. Ensure
sample secrets never appear in the output.

### DECL-04.1 — Requirements and approval (locked)

Use `requires` for prerequisites such as permissions and entitlements.
Only models composed with `.use(approvable)` expose `approval` on actions.
Apply the capability before declaring protected actions. Installing the
package alone enables nothing. Enabling the capability alone selects no
reviewer. Keep `requires` available independently.

Use `approval` for additional consent. Normalize a direct reviewer or
relationship selector into a policy with a `by` requirement. Accept an
inline policy or a reusable policy under the same property. This keeps
review visible when a rule grows from one reviewer to a shared policy.

```ts
const editorial = approval({ by: Editor })
const Article = model('Article', articleFields)
  .use(approvable)
  .actions({
    publish: {
      requires: CanPublish,
      approval: editorial,
      set: { published: true },
    },
  })
```

Remove the capability and verify TypeScript rejects the approval property.
Reject untyped declarations at registration with a suggestion to add
`.use(approvable)`. Never silently ignore a review rule. Apply the same
check to extracted action maps and nested contributions.

Verify that `approval: Editor`, `approval: { by: Editor }` and
`approval: editorial` require equivalent consent in the same scope.
Deny an ineligible caller even with approval. An eligible caller still
needs the required consent before the protected change can proceed.
Preserve the existing billing threshold shorthand and SEC-04 checks.
Reviewer resolution and business lifecycle rules remain separate.

### DECL-04.2 — Shared properties and capability extensions (locked)

Actions, queries, decisions, jobs and workflows share `input`, `output`,
`requires` and `run` with the semantics of their operation kind. Only
record mutations may replace `run` with `set`. Keep queries read-only,
decisions atomic and workflow review steps explicit.

Model capabilities can extend the action declaration itself. Expose only
properties contributed by the composition at the point of declaration.
Use the same public behavior contract for SDK, application and third-party
extensions. For example, only `.use(approvable)` supplies `approval`.
This keeps autocomplete relevant and makes a property's origin inspectable.

Reject missing capabilities, unsupported properties and conflicting
contributions at registration and statically where known. Extensions
cannot override built-in semantics, bypass validation or grant authority.
Specific custom property names and execution hooks remain separate decisions.

Verify that a custom behavior makes its typed property available only on
composed models. Reject the same action on a bare model, including through
an imported map. Reject `set` on a query, decision, job or workflow.
Verify a job and workflow can declare `input` and `run` without model
capabilities. Check diagnostics identify the unsupported property.

### Laravel-style conveniences

A page can use typed references such as `Contact.list` and `Contact.create`. No
controller is required or generated, even with `--all`. A custom operation has
a named reference. Declare actions directly on the exported model and
extract shared functions without registering another layer.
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

The typed client is `client` from `@ta-sdk/interop/client`. It takes its types from
the `Api` value the server runs, so nothing is generated and there is no separate
`@ta-sdk/client` package. `@ta-sdk/react` holds the behavior pages share: running an
operation, reading lists again after a change, wording refusals, and knowing what to
offer. Components are files the app owns: the example CRM has a list, a board, a
calendar, charts and settings, all drawn from `Api.outline`. A board moves a card only by
running an action of the model. React and Vite are approved for this
repository. PKG-01.9 still defers live queries and optimistic updates in
`@ta-sdk/react`, and all of `@ta-sdk/forms` and `@ta-sdk/ui`. Preserve
the browser contracts below for future work. Verify that a server-only
app builds and runs an authorized operation without any of these packages.
Optional HTTP and OpenAPI support must work independently of them.

| Area | Product contract |
| --- | --- |
| App structure | Start with ordinary TypeScript files and named exports. Generators write editable code. Explicit registration determines what runs and which operations are public. No mandatory app factory. |
| Model | Keep schema, queries and actions together. Generate scoped CRUD over Domain. |
| Types | Preserve Effect success, failure and service requirements through the server boundary. Give the browser typed public references and validated results. Keep server implementations and secrets server-side. |
| Identity and tenancy | Use Better Auth for identity. Personal apps can run without tenancy. Adding `@ta-sdk/tenancy` enables shared workspace ownership. Keep global access explicit. Resolve identity and membership on the server. Scope writes, reads, relationships, unique constraints, caches, subscriptions and background work. Deny unauthorized operations even when invoked directly. |
| UI | Specify data freshness per query. Frontend bindings remain open. |
| Runtime | Alchemy owns infrastructure, stages, secrets, bindings and deployment. Start with Cloudflare. Allow other Alchemy hosts, including Rivet for keyed durable state. |
| Async and live data | Use explicit triggers for jobs, queues for buffered work, workflows for resumable steps and sagas for compensation. Give live reads an explicit change source and a reconnect and revocation strategy. See [runtime contracts](https://github.com/thoriqakbar0/ta-sdk/blob/64d14ae7d4a9b7945f35d85ea1027d42c7a001f5/docs/planning/runtime.md). |

Core exports `job` and `workflow` (PKG-01.6) alongside the proposed `query` and `action` helpers.
The default starter adds `model` and field helpers from `@ta-sdk/db`. Core can run
without the SQL package. The exact signatures remain experimental. Test shorthand
against native Alchemy Domain before committing to it.

## Model convention

### 01 — Models as Effect schemas

A **model** is an Effect Schema enriched with persistence metadata, relationships
and typed operations. Its first argument names it. The name sets the table, the ID
prefix, the operations and their grants, so renaming a variable or file never moves
data. Export the model by name from a singular file in `models/`.
Alchemy Domain executes its operations. The mapping from SDK models to Domain
models remains open.

```ts
// models/contact.ts
import { Schema } from 'effect'
import { model, text, email, date, boolean, oneOf, belongsTo, auditable } from '@ta-sdk/db'
import { Branch } from '~/models/branch'
import { Company } from '~/models/company'

export const Contact = model('Contact', {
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
  .use(auditable)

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

**03.1 — System fields.** Every persisted model receives a typed
`id` such as `Id<typeof Contact>`, which reads as `contact_${string}`, plus `createdAt` and `updatedAt` as `Date`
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

`Contact.delete`, `Contact.restore` and `Contact.forceDelete` take the record or
its ID and revision, and need the grants `DeleteContact`, `RestoreContact` and
`ForceDeleteContact`. Deleting and restoring each advance `revision`.
`Contact.deleted` is a query over the deleted records. It needs `RestoreContact`,
because it is there for whoever may restore. An operation on a record of the
other kind fails with `NotFound`, as if the record did not exist. A link to a
deleted record loads as `null`, and a new link to one fails with `MissingReference`.

**03.4 — Uniqueness after deletion.** By default, only active records reserve
unique values. Use `text.unique({ includeDeleted: true })` to keep a value
reserved until permanent deletion. Support the same option for composite keys.
Enforce uniqueness atomically within the owning scope. If another active record
has claimed the value, restoration returns a typed uniqueness error and leaves
the original record deleted.

**03.5 — Permanent deletion of a referenced record.** A `belongsTo` relationship
defaults to `restrict`. Block deletion while dependent records exist, soft-deleted
ones included. Opt into
`.onDelete('cascade')` to delete dependents or `.nullable().onDelete('setNull')`
to clear their reference. Reject `setNull` on a non-nullable relationship.
Enforce scope boundaries and business rules throughout the operation.

**03.6 — Audit history.** Opt into `.use(auditable)` independently of recovery.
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
`contact.company` only when loaded. Writes take `{ companyId: company.id }`, so
the same name is written, stored and read. The database verifies that the
company exists in the same scope.

**04.2.1 — Trees.** `parent: belongsTo(itself).nullable()` links a model to itself, because its
own name does not exist yet while it is declared. The database refuses a change that would put a
record under itself, in the same transaction as the change, with `UnderItself`.
`Unit.where({ parentId: { within: id } })` finds every record below `id`.
`Project.where({ unitId: { within: id } })` finds the projects of that unit and of every unit below
it, in one query, also in a count. The answer tells the caller about the tree, so it needs the grant
`ListUnit` beside `ListProject`, as loading the units would. An ID of another scope finds nothing.
Projects of a deleted unit are included, also when the caller names the deleted unit itself.
It needs exactly one readable link of `Unit` to itself. With two, naming the tree to follow is open.
A caller who has a role in one branch walks only through the records they see, so `within` a hidden
record finds the same as an ID that never existed. See [Model-defined scopes](#model-defined-scopes).
The other way, reading the records above one, is open too. [examples/organisation](examples/organisation/README.md)
reads the whole tree at once to find which setting is in force.

**04.3 — Loading.** Use `.with({ company: Company, deals: Deal })` for explicit,
batched loading. The related model is passed in, so both directions are checked at
compile time with no generated code and no registry. A name that is a link loads one
record. Any other name loads a page of the records that link back, and
`Deal.by('seller')` says which link when there are two. Pass a query to filter, sort
or load further, as in `Company.with({ deals: Deal.where({ stage: 'open' }) })`.
Enforce scope and authorization at each step. Avoid a separate query per parent.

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
query uses Drizzle to filter before pagination. Beside a plain value, a field
takes `not`, `oneOf` and, for numbers and dates, `min` and `max` with both ends
included. A `text` or `email` field also takes `contains`: 1 to 100 characters found anywhere in
it, where only A to Z match in either case. It reads every record that the other conditions leave,
so an index, ranking and search over several fields stay with `@ta-sdk/search`, which is open.
`null` matches an empty field. A filter may name only fields the caller
can read. Apply scope, visibility and
deletion rules inside the related query too. Multiple qualifying deals must
not duplicate the contact.

**04.6 — Constrained loading.** Accept `where`, `orderBy`, `limit`, `select`
and nested `with` options on a relationship. Apply limits per parent. Keep
parents with zero matching children and return an empty page for them.

**04.7 — Named aggregates.** Support `count`, `sum`, `avg`, `min` and `max` over
typed paths with independent filters. Aggregate authorized rows and fields in
SQL. A limit on loaded deals must not truncate the revenue calculation.

Built for the fields of the model itself, as the end of a query:

```ts
import { avg, count, sum } from '@ta-sdk/db'

const { open, won, deals } = yield* Deal.where({ ownerId }).aggregate({
  open: sum('amount', { where: { stage: 'proposal' } }),
  won: sum('amount', { where: { stage: 'won' } }),
  deals: count(),
})
```

It is one read under the grant `List<Model>`, so all results see the same records. `within`
in any filter needs the same extra grant as in the query itself. It takes the fields that
`where` takes: `sum` and `avg` numbers, `min` and `max` also dates and datetimes. Empty
fields are left out. Over nothing `count` and `sum` give 0, and the others `null`. A sum of an
`integer` field is exact, or the call fails with `SumTooLarge`. One call takes 1 to 40
aggregates. The [example CRM](examples/crm/README.md#say-what-deals-are-worth) shows such sums on
its board and first page. Paths through a link, such as `sum('deals.amount')`, and results beside each
loaded record, as in the example under 04.8, are still open.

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
`after` takes the `nextCursor` of the page before. A numbered page has the same
shape, cursor included. `stream()` reads in batches of the largest page.
The `list` operation that `expose` gives agents and HTTP callers is `paginate`
with a cursor, because one reply must stay small.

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

**05.9 — Model actions and instance calls (locked).** Bind named actions
as described in 05.9.1. An action receives the current authorized record
and proposes a change or returns a typed failure. Execute it through an
Alchemy Domain command with the same scope, revision, idempotency and audit
rules as generated writes. Keep server-managed fields protected from generic
client writes.

```ts
export const Deal = model('Deal', dealFields).actions({
  win: {
    *run(deal) {
      if (deal.stage !== 'open') {
        return yield* new DealNotOpen()
      }
      return { stage: 'won' }
    },
  },
})
```

Invoke record actions as typed instance methods, for example
`yield* leave.schedule()` and `yield* leave.cancel()`. The receiver supplies
the record. Keep the named action reference for roles and registration.
For example, `deal.win()` and its permission reference identify the same
command. Use `Deal.win` for its reference as specified in DECL-03.3.
Exporting the action does not register it for clients. Verify that an authorized
call wins an open deal. A fresh call against the current revision of a closed
deal must fail with `DealNotOpen` and leave its state unchanged. See 05.15.1
for the same action with a business event.

**05.9.1 — Model behavior and composition (locked).** Define behavior
inline by default. Keys in `.actions({ ... })` become typed instance
methods. Allow individual definitions and reusable action maps to be
extracted and composed without changing callers. Keep common behavior
visible on the model and let applications share it as they grow.

Use `.use(...)` as a first-class capability mechanism for combined fields,
relationships, actions, queries and events. Application and SDK capabilities
use the same contract. Preserve inferred types and expose the origin of each
member for inspection. Reject incompatible requirements and conflicting
members visible to the SDK. Ordinary object spread can erase duplicate keys
before registration. Use separate calls for checked composition. Never
grant permissions or publish an API through composition.

Verify that an inline publish action, an extracted definition, a shared
action map and a publishing capability each support `yield* article.publish()`
with equivalent authorization and command identity on the same model.
Reject incompatible field types and duplicate capability members. Verify
a capability introduces no publicly callable operation by itself.

**05.9.2 — Checked composition (locked).** Accept one action map per
`.actions()` call. A single map works on its own. Chain calls and mix
them with `.use()` to preserve the boundaries between contributions.
Defer multiple arguments to a single call.

```ts
const Article = model('Article', { title: text(), published: boolean().default(false) })
  .actions(publishing)
  .use(timestamps)
  .actions({ rename: { set: ['title'] } })
```

Each call returns a progressively typed definition retaining prior fields,
relationships, capabilities, methods and references. Use `.actions()` for
methods on the existing shape. Use `.use()` for reusable capabilities
that can supply their own fields, relationships, methods and events.

Verify the example retains the timestamp fields, `article.publish()`,
`article.rename({ title })` and `Article.publish`. Add another publish
action through either method. Reject known duplicates at type checking
and all visible conflicts at registration, including untyped extensions.
Name the conflict and suggest a fix. Never silently replace a member.

**05.9.3 — Authoring model behaviors (locked).** Use `behavior()` from
`@ta-sdk/db` for contextual typing and composition. Accept compatible plain
objects through the same contract. Configure a behavior with an ordinary
TypeScript function returning a definition. Compose behaviors with
`.use()` and `.actions()` before attaching them to a model.

```ts
const archivable = behavior({
  fields: { archived: boolean().default(false) },
  actions: {
    archive: { set: { archived: true } },
    unarchive: { set: { archived: false } },
  },
})

const manageable = (initial: string) =>
  behavior({ fields: { status: text().default(initial) } })
    .use(archivable)
    .actions({ qualify: { set: { status: 'qualified' } } })

const Contact = model('Contact', { name: text() }).use(manageable('new'))
```

Use the same authoring contract for application, SDK and third-party
behaviors so sharing capabilities requires no separate plugin registry.
Preserve 05.9.2 conflict checks across nested contributions. Attaching
a behavior grants no permissions and exposes no client operations.

Verify Contact starts with status new and archived false. Check both
`contact.archive()` and `contact.qualify()` are inferred. Reuse the
definition on another model with a different initial status and verify
independent defaults. Reject a second contribution of archive. Check
the plain object equivalent yields the same operations and permissions.

**05.9.4 — Behavior invocation (locked).** Pass the behavior directly
to `.use()` when its defaults suffice. Call it only to supply options
or required arguments. Apply this convention to SDK, application and
third-party behaviors. A factory with required arguments has no bare form.

```ts
const Article = model('Article', articleFields).use(approvable)
const PriorityLead = model('PriorityLead', leadFields).use(manageable('priority'))
```

Default and configured forms use the same composition and conflict checks.
Verify the default reference exposes its typed contributions without an
empty call. Check a configured variant retains them and reject a missing
required argument. Keep the descriptor implementation open.

**05.10 — Action inputs (locked).** Apply DECL-03.1. Omit `input` for
record-only handlers. The following action accepts a percentage.

```ts
const discount = { percentage: number.min(0).max(100) }

const actions = {
  discount: {
    input: discount,
    set: (deal, { percentage }) => ({
      amount: Math.round(deal.amount * (1 - percentage / 100)),
    }),
  },
}
```

Equivalently, use `input: Schema.Struct(discount)`. Validate before
running the handler. Action inputs grant no generic field access.
Verify both forms with a deal worth 1,000. Calling
`yield* deal.discount({ percentage: 10 })` should set the amount to 900.
A percentage of 101 must fail validation without changing the record or revision.

**05.11 — Action results (locked).** Return a patch from the handler for the
common case. The caller receives the updated record projected through the
authorized output schema, including its new revision. Use `reply(changes, result)`
when callers need a specific business result. Apply only the changes to the
record and return only the validated result to the caller.

```ts
// Inside the discount handler, after calculating the new amount
return reply({ amount }, { saved: deal.amount - amount, finalAmount: amount })
```

Use the native Domain reply for the committed outcome. Neither form may expose
private fields. For a discount from 1,000 to 900, verify the custom reply reports
100 saved and 900 final. Change the amount again and retry the original request.
Recheck access and replay the original reply without applying a second discount.

**05.12 — Custom reply schemas (locked).** Use the `output` property
from DECL-03.2 with or without input. Infer the result from the schema.

```ts
const DiscountResult = { saved: integer(), finalAmount: integer() }
const actions = {
  discount: {
    input: discount,
    output: DiscountResult,
    run: applyDiscount,
  },
}
```

The handler returns the custom reply in 05.11. For the discount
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

export const salesDashboard = query({
  run: () => Effect.all({
    contacts: Contact.count(),
    openDeals: Deal.where({ stage: 'open' }).count(),
  })
})
```

Use `query({ run })` with optional `input` and `output` properties.
Apply DECL-03.1 and DECL-03.2. A query reads data without mutating it.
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
export const transferStock = decision({
  input: { from: Inventory.ref, to: Inventory.ref, quantity: integer.min(1) },

  *run({ from, to, quantity }) {
    if (from.quantity < quantity) {
      return yield* new InsufficientStock()
    }
    return [
      from.change({ quantity: from.quantity - quantity }),
      to.change({ quantity: to.quantity + quantity }),
    ]
  },
})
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
Domain. Event recording is independent of the `.use(auditable)` history feature.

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
const BaseDeal = model('BaseDeal', dealFields)
export const DealWon = BaseDeal.event({ amount: integer })

export const Deal = BaseDeal.actions({
  win: {
    *run(deal) {
      if (deal.stage !== 'open') {
        return yield* new DealNotOpen()
      }
      return deal
        .change({ stage: 'won' })
        .emit(DealWon, { amount: deal.amount })
    },
  },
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
Built so far: a cursor of a list belongs to its scope, the caller's branches and the query.
Validate revisions against authoritative state. Keep short-lived leases
internal as a backstop. An unexpired lease never overrides revocation or
replaces a required check. Withhold protected data if verification fails.

Make the final authorization check and release of protected data one
indivisible decision with respect to revocation. Release occurs when the
system can no longer prevent disclosure. If revocation takes effect first,
withhold the data even if a worker already checked access. If the system
cannot establish that ordering, withhold the data. Apply SEC-07.3 to
external dispatch.

Observe logout, session expiry and changes to membership, roles, field grants
and policy even without a data write. Stop affected deliveries, discard
buffered results and clear affected SDK caches across connected clients.
End subscriptions on loss of access. Reject stale cursors and resynchronize
after placement changes. Require fresh authorization before resuming.
Recheck the permitted output before returning an idempotent result. Never
repeat the committed write to regenerate a reply.

Pause a salary watch after checking access but before releasing a buffered
update. Revoke salary access and resume before lease expiry.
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

**05.17.3.1 — Database adapter inference (locked).** In the Alchemy
stack, accept a recognized resource directly when its trusted type and
configuration identify one supported adapter. Derive the required runtime
binding through Alchemy and provide the same Effect Layer and capabilities
as explicit selection. This removes repeated wiring while preserving the
driver isolation in 05.17.2. Keep placement, credentials and grants explicit.
Never infer a dialect from a name or load drivers through the root import.

For example, use a recognized PostgreSQL resource for east and an explicit
adapter for a custom west client. The syntax is illustrative.

```ts
const shards = {
  east: infra.east,
  west: Postgres.layer({ client: westClient }),
}
```

Accept compatible explicit Layers even when inference is available.
For an ambiguous connection, require an explicit adapter such as
`Postgres.layer(connection)`. Reject unresolved or incompatible choices
before provisioning or writing. Report the logical database, target,
reason and corrective action without credentials. Make inferred and
explicit selections inspectable. Leave inspection syntax open.

Prototype each resource and runtime pair before enabling inference.
Compare inferred and explicit capabilities and scoped query results.
Verify a D1-only bundle contains no unrelated drivers or deployment
credentials. Check that a custom client creates no second pool, an
ambiguous target causes no provider change, and switching to equivalent
explicit wiring preserves existing workspace assignments.

**05.17.3.2 — Database resource wiring (locked).** In stack code, prefer
ordinary TypeScript imports of Alchemy declarations so a developer can
trace a shard to its resource without generating bindings. Allow explicit
injection for tests, dynamic stacks and providers that cannot safely
separate declarations from runtime code. Both paths follow 05.17.3.1.

For example, the stack can import a shard pair or supply an equivalent
pair to a factory. These are alternative configurations.

```ts
import { east, west } from './infra'

const crm = Database.shard({ by: workspace, shards: { east, west } })

type Shards = { east: typeof east, west: typeof west }
const makeCrm = (shards: Shards) => Database.shard({ by: workspace, shards })
```

Keep resource declarations in the stack. Pass only the required runtime
bindings to the application. Enable direct imports for a provider only
after proving that import alone provisions nothing and runtime bundles
exclude provider management clients and deployment credentials. Otherwise
use explicit injection and enforce the same isolation checks.

Rename an export and expect a diagnostic at the import. Remove a required
binding and expect validation to stop before any provider change. Inject
test resources and verify the same scoped read without deployment. Switching
wiring for equivalent targets must preserve existing workspace assignments.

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

**05.17.4.3.3 — Composable allocation rules (locked).** Use declarative
`when` rules by default. Accept a typed allocation function for custom
selection. Both forms nominate candidates from the declared shard keys.
The database package consumes generic conditions without importing billing.
Core supplies `all`, `any` and `not` so apps can combine named conditions
and typed predicates without giving condition arrays a second meaning.
Existing `requires` lists still require every entry.

```ts
import { all, any, not } from '@ta-sdk/core'

const crm = Database.shard({
  by: workspace,
  shards: { shared, east, west },
  allocate: [
    { when: any(plans.free, plans.starter), shards: ['shared'] },
    {
      when: all(plans.pro, not(suspended), w => w.members > 100),
      shards: ['east', 'west'],
    },
  ],
})
```

For a separate app without billing, a function such as
`allocate: w => w.members > 100 ? ['east', 'west'] : ['shared']`
can nominate candidates from verified workspace data. Validate keys
statically where possible and reject unknown targets before reservation.
An unavailable fact stays distinct from false. In particular, an unavailable
suspension check cannot satisfy `not(suspended)`. Conditions confer no
authority. Apply verified residency, capacity and least-assigned selection
under 05.17.4.3 to both forms. Provisioning still requires explicit opt-in.

Verify Free and Starter each select shared. For an eligible Pro workspace
with 101 members, exclude a full east shard and select west. Repeat with
the function and the same limits. Remove required evidence and expect no
reservation. Retry concurrently and expect one assignment. Changing plans
never moves an existing workspace without an explicit migration.

**05.17.4.3.4 — Overlapping allocation rules (locked).** For a new
workspace, intersect the shard sets of every matching declarative rule.
Each match narrows eligibility, so reordering rules cannot widen access.
Omitting `allocate` leaves all permitted shards eligible. With rules
configured, reject missing required evidence, no match or an empty
intersection before reservation. Distinguish these reasons and identify
conflicting rules and candidate sets in authorized diagnostics.

```ts
const allocate = [
  { when: plans.pro, shards: ['singapore', 'tokyo', 'london'] },
  { when: region.asia, shards: ['singapore', 'tokyo'] },
]
```

For a Pro workspace matching both rules, verify that either order yields
Singapore and Tokyo. Independently enforce mandatory residency using
verified evidence under 05.17.4.3. A rule or shard name cannot establish
residency. Apply capacity limits, then select the least-assigned remaining
shard and persist the assignment atomically.

Replace the second set with a disjoint target or make neither rule match.
Expect no reservation or provider change even with provisioning enabled.
The same applies if mandatory restrictions exclude all candidates. Only
capacity exhaustion of an otherwise eligible pool can trigger 05.17.4.4.
Recheck the saved assignment after a plan change. It stays in place
until an explicit migration under 05.17.4.8.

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

**05.17.4.4.1 — Shard pools (locked).** Group eligible databases in
named pools so a new shard can join a pool without editing allocation
rules. Declare a pool inline or extract a reusable typed pool reference.
These pools describe placement, separate from driver connection pooling.
A plain `shards` map describes one implicit pool, fixed by default.
The explicit `provision` form in 05.17.4.4 opts that pool into expansion.

For example, keep Free fixed and allow Pro to grow to ten total shards,
including east and west. The following SDK syntax is illustrative.

```ts
const crm = Database.shard({
  by: workspace,
  pools: {
    free: { shards: { shared } },
    pro: {
      shards: { east, west },
      capacity: [limit(workspace, 500)],
      provision: postgresProvider,
      maxShards: 10,
    },
  },
  allocate: [
    { when: plans.free, pool: 'free' },
    { when: plans.pro, pool: 'pro' },
  ],
})
```

Alternatively, reference typed pools directly in the allocation rules.

```ts
const standard = Database.pool({ shards: { shared } })
const premium = Database.pool({
  shards: { east, west },
  capacity: [limit(workspace, 500)],
  provision: postgresProvider,
  maxShards: 10,
})
const allocate = [
  { when: plans.free, pool: standard },
  { when: plans.pro, pool: premium },
]
```

A pool reference includes eligible new members. An explicit list of shard
keys stays limited to those keys. Enforce every matching rule under
05.17.4.3.4, mandatory residency and provider limits before expansion.
Require explicit expansion authority, an Alchemy provider binding and
a resource ceiling. Never expand to resolve a conflict. Verify the new
target against the same constraints before activation. Keep existing
assignments intact. Capacity inheritance is deferred under 05.17.4.4.2.

Test both forms with full pools. Free returns a capacity error. Two Pro
requests that fit on one new shard create only one. Interrupt and retry
creation, then fail migration. Expect no duplicate database and no traffic
until migration and readiness checks pass. At ten shards, reject expansion.
Reject an ineligible region even when the pool has room to grow.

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
const Contact = model('Contact', { owner: belongsTo(User) }).scope(workspace)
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
import { role } from '@ta-sdk/core'
import { Document } from '~/models/document'

export const viewer = role(Document.read)
export const editor = role(Document.read, Document.create)
```

```ts
// models/document.ts
import { expose, model, text } from '@ta-sdk/db'
import { api } from '@ta-sdk/interop/http'
import { workspace } from '@ta-sdk/tenancy'

export const Document = model('Document', {
  title: text.editable(),
}).scope(workspace)

export const Documents = api('Documents', [expose(Document, ['list', 'create'])])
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

**Built so far** in [`@ta-sdk/auth`](packages/auth/README.md): sign-up, log in and log
out by email and password, with the ordinary `balanced` limits of 1 hour idle and 24
hours in all. A workspace is a Better Auth organization, and its member's role decides
the grants for the whole workspace. Roles in one branch are rows of a table of ours, `branchRole`, one for each member
and branch. They are read on every call and go with the membership. `Auth.addMember` and `Auth.removeMember` change both, with
`within` for a branch, and check no grant, so only the app's server calls them.

A page calls `ListMembers`, `AddMember` and `RemoveMember`, which a role holds only when it lists `memberOperations`. Each needs
the grant of its own name for the whole workspace, takes the workspace from the session, and answers only a page of the
app. `AddMember` takes only people who are members already. Nobody changes or takes back their own role for the whole
workspace (`OwnRole`), and the last member who holds `AddMember` there cannot be removed (`LastToGiveRoles`). The check of the caller's grant and
the change are one statement, so of two owners who remove each other one stays. `AddMember` can give every role, also the owner's.

Three things differ from the design until they are built:

- Any call counts as activity, because a background call cannot be told apart yet.
- Log in opens the workspace joined last. A tab cannot select its own yet.
- An email is not verified, and there is no freshness check for sensitive actions.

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

**SEC-06.3.3.1 — Native Alchemy secrets (locked).** Use Alchemy's
secret providers and native bindings directly. Keep one configuration
path so developers can trace where a secret comes from. No SDK vault,
custom secret wrapper, Varlock or fnox dependency is required.

- For a Worker-specific key, resolve Effect `Config.Redacted("STRIPE_KEY")`
  in the Alchemy stack and deploy it as a Worker secret. A provider such
  as 1Password can supply the value. Updating the source alone does not
  refresh the deployed binding.
- For a shared or independently rotated key, bind the specific Cloudflare
  Secrets Store entry with `Cloudflare.SecretsStore.ReadSecret` in the
  Worker's construction phase. Read its current value at runtime. Rotating
  a separate upstream vault entry does not update this store automatically.

Use Cloudflare bindings for server-side application secrets. Declare
the binding through Alchemy and scope it to the intended stage and Worker.
Keep management authority separate from access to a bound value. Never
expose values in CLI output, client bundles or incident records. Verify a
missing binding stops the dependent operation without reading a different
stage's secret. Test both paths with distinct non-production values.

### SEC-06.3.4 — Local development authentication (locked)

When the app configures authentication, `ta dev` uses its real login flow
with development credentials by default. Reuse a valid local app session.
Otherwise follow the app's guest and sign-in rules. Missing credentials,
expiry or denial must never switch the developer to a test identity.
Apps without authentication can start without a login.

Offer a local identity switcher for testing guest, workspace and branch
access. With auth configured, require explicit opt-in to use it. Only
allow the switcher on authenticated loopback tooling with verified local
resources and isolated development data. Never mount it in previews or
deployed environments. Test identities have no implicit operator grant.
Use the same authorization checks as real users and isolate sessions and
cached results on each switch. Keep the real login flow available.

Verify a signed-in developer keeps their session on restart while valid.
Reject an expired session on a protected route. Switch from owner to a
branch member and verify owner-only data disappears and writes fail.
Refuse test identities against a production binding labeled local.

### SEC-06.4 — Service identities and API keys (locked)

Expose `ApiKey` from `@ta-sdk/auth`. An explicit owner keeps personal keys
usable without tenancy and avoids adding credential methods to models.

```ts
import { ApiKey } from '@ta-sdk/auth'

const shopify = yield* ApiKey.create({
  owner: workspace,
  name: 'Shopify',
  allow: [Contact.read, Order.create],
})
```

Use `owner: user` for personal keys. Manage keys with `ApiKey.list({ owner })`,
`ApiKey.rotate(id)` and `ApiKey.revoke(id)`. Check management authority on
the server for each operation. Verify the issuer may grant every requested
operation in that scope. Never return key material in lists or audit events.

Use Better Auth's API key plugin for issuance and verification. Reuse
organization ownership where it is authoritative. For app-owned workspaces
require an explicit verified mapping or reject issuance. Never silently
assign a workspace key to its creator.

A workspace key authenticates a scoped service actor under SEC-06.1.
A personal key is limited by the user's current authority. Enforce the
key's allowlist and current policies on every call. Audit the issuer,
owner and credential reference separately. Rotation preserves ownership
and scope. Revocation denies further use of the revoked credential.

Verify Shopify can read an authorized contact in Acme but cannot delete
it or read Globex contacts. Reject issuance by a member without grant
authority. Verify revoked keys fail and personal keys work without tenancy.

### SEC-06.5 — Scoped operator access and temporary elevation (locked)

Use the same role syntax and authorization engine for internal operators
and application users. Keep their grants separate. Neither deployment
access nor workspace ownership confers an operator grant. Enforce checks
on the server across Admin, CLI and direct requests without requiring
the Admin package.

```ts
const Support = role('support', {
  allow: [Contact.read, Job.read],
  elevate: [Job.retry],
})
```

Grant Sarah this operator role for Acme in production. Within that scope,
allow ordinary reads under current policies. For an eligible retry return
the typed failure `ElevationRequired` before doing any work. Deny every
other action or scope unless independently authorized. Do not prompt an
ineligible caller to elevate.

Show the requested operation and target, record the reason and require
fresh authentication and applicable approvals. Rotate the session ID on
elevation. Bind temporary access to the operator, session, stage, workspace,
applicable branch and approved permissions. Apply SEC-06.2 limits and any
shorter grant deadline. Recheck the operation before execution. Elevation
cannot replace SEC-04 approval or override a denial. Audit decisions and
end elevated access on expiry, revocation or explicit termination.

Verify Sarah can retry an Acme job only after elevation and cannot retry
a Globex job with the same grant. Revoke the role before a queued retry
and verify no effect. Confirm Acme's owner without an operator grant
cannot invoke the same management command directly.

### SEC-06.6 — Browser origins, host validation and CSRF (locked)

Default to same-origin browser access. Derive the canonical origin from
trusted Alchemy deployment configuration for each stage. Use the actual
loopback listener in development and the deployment URL when no custom
domain is set. Declare custom domains once in Alchemy. Verify generated
URL availability per adapter before enabling protected routes. If the
origin cannot be established, require explicit trusted configuration.
Never infer trust from an incoming Host or forwarded header.

Validate target hosts and ports. Honor forwarding metadata only from
configured proxies. Require explicit extra frontend origins per stage
and surface, matching scheme, hostname and port exactly. Keep Admin,
application and preview trust separate. Restrict credentialed CORS to
approved origins. Never grant access by wildcard or shared parent domain.

Keep Better Auth protections enabled and validate redirect targets.
Protect cookie-authenticated writes against CSRF on every SDK route,
including Admin and handlers calling Better Auth APIs directly. Reject
untrusted origins. Missing or null origins require independent CSRF
evidence or denial. Keep GET operations read-only. Authenticate webhooks
and machine calls separately. Record suspicious rejections under SEC-11.

Verify a same-origin write succeeds with valid authorization. With the
same cookies, reject a preview writing to production and a foreign site
writing to local Admin. Reject spoofed hosts before any side effect.

### SEC-06.7 — MFA and sensitive operation reauthentication (locked)

Use Better Auth to verify human users. Ordinary users may enroll in MFA
voluntarily. Require MFA for privileged production operators. Apply the
strongest requirements from SDK defaults, app, workspace, role and
operation policies. Let apps declare sensitive custom actions. Enforce
these checks on the server even when callers bypass the UI.

- Ordinary reads and edits use the valid session. Require recent
  authentication for email or password changes and personal key issuance.
- Require recent MFA for privileged keys, sensitive exports, operator
  grants, production restores and workspace deletion. Confirm deletion
  explicitly. Keep SEC-04 approvals and SEC-06.5 elevation independent.
- Apply SEC-06.2 freshness limits to the required proof. If proof is
  missing or stale, pause before any effect. Recheck current permissions,
  target and required proof before execution. Never silently downgrade.

If MFA is required but absent, verify identity independently of the
existing session before enrollment and verify the new factor before use.
Require an existing factor or verified recovery to replace or disable MFA.
Notify the account owner of factor changes and recovery code use. Rate-limit
failures and apply SEC-11 to suspected or confirmed compromise. Detailed
recovery procedures remain open.

Verify that an ordinary read succeeds while a sensitive export waits for
MFA. Revoke access during the challenge and verify no export runs after
successful verification. Reject a factor replacement using only a session.

### SEC-07.1 — Event fields and disclosure (locked)

Keep the internal Alchemy Domain history needed to reconstruct state
under 05.15 separate from what each consumer receives. Restrict access
to that history. Never forward a stored record or change set by default.

For generated notifications, deliver only the event type and record
reference to authorized consumers. Resolve any further reads under current
permissions. A reference grants no access. For business events, reuse the
fields declared by `Model.event(fields)` as the maximum payload. Check the
consumer's current stage, tenant, record and field permissions before each
delivery, including retries. Withhold delivery if a required field cannot
be disclosed. Apply the destination's own restrictions to logs, analytics,
audit history and webhooks.

Verify a contact creation notification omits email and salary. Verify an
authorized billing consumer receives the declared `DealWon.amount` while
an unauthorized webhook receives nothing. Revoke access before retry and
verify no disclosure. Internal replay must still reconstruct the same state.

### SEC-07.2 — Safe errors, receipts and retention (locked)

Use native Effect typed failures for expected business errors. The SDK
provides safe responses, redacted diagnostics, correlation IDs and write
receipts by default. Keep internal fields private unless explicitly
approved for the recipient. For unexpected failures return a generic
error and request ID. Never copy credentials, raw bodies, stack traces
or unfiltered provider errors into public responses or routine logs.

Keep enough protected receipt data to honor 05.8, including partial
results. Recheck authorization before replay. If a payment provider
times out after submission, report an unresolved outcome and reconcile
before retrying the charge. A timeout alone cannot prove failure.

Supply configurable retention defaults by data category and allow
operation-specific overrides. Cover logs, receipts, audit, incidents,
analytics and backup copies. Enforce the supported retry window when
validating retention. Expiring a receipt must never silently turn an
old request into a new write. See SEC-07.2.3 for retention profiles.
See SEC-07.2.4 for diagnostic disclosure and temporary elevation.

Simulate a lost payment response with synthetic secrets in the error.
Verify one charge, the original authorized outcome after reconciliation,
redacted diagnostics linked by request ID and no duplicate after expiry.

### SEC-07.2.1 — Declarative errors and public disclosure (locked)

Declare business failures with `error` from `@ta-sdk/core`. Return native
Effect-compatible typed failures. Keep direct Effect errors supported.
A stable code identifies the failure internally. An explicit public
message opts the code and message into disclosure to authorized callers.
Fields stay private by default, even when the message is public.

```ts
const InvoiceAlreadyPaid = error(
  'InvoiceAlreadyPaid',
  'This invoice has already been paid.',
)
const InsufficientStock = error('InsufficientStock', {
  message: 'Insufficient stock.',
  fields: { available: Schema.Int, requested: Schema.Int },
})
const PaymentProviderUnavailable = error('PaymentProviderUnavailable')
```

Use `yield* InvoiceAlreadyPaid()` or supply the declared fields to the
factory. Send only the approved code, static message, optional static `next`
step and request ID. `disclose` gives a tagged Effect error class the same public
form. It can also add a `detail` drawn from facts the caller may know, such as
which input field broke which rule.
Never infer disclosure from an Effect tag or raw exception message.
Return a generic error and request ID for undeclared or internal failures.

Verify a stock failure preserves both numbers for internal handling while
the client receives neither. Confirm the provider error exposes no
internal code or cause. Deny unauthorized requests without revealing
invoice status.

### SEC-07.2.2 — Receipt contents and storage (locked)

Generate receipts automatically for logical writes. Commit the receipt
and local mutation in the same database transaction. If the adapter
cannot guarantee atomicity, reject the atomic write before any effect.
Ordinary writes require no separate receipt service or configuration.

Scope each receipt to the stage, tenant, actor, authorization scope,
operation and idempotency key. Store a protected request fingerprint,
status and the minimum protected data needed to reproduce the original
outcome, including per-item bulk outcomes. Preserve original values when
a reference alone would return changed data. Avoid raw requests, whole
response snapshots and unrelated private fields. Recheck current authority
before disclosing results and enforce payload conflicts under 05.8.

For external effects, persist the intent and stable operation reference
before dispatch. Use durable workflow coordination and reconcile uncertain
outcomes with the provider. Never assume a local transaction covers a
remote charge. For a completed invoice payment, keep the original payment
ID, amount and currency if those fields form the promised result.

Lose the response, edit the invoice and replay the same authorized request.
Expect the original outcome and one payment. Interrupt a local transaction
before commit and verify neither the mutation nor its receipt survives.

### SEC-07.2.3 — Retention profiles and retry windows (locked)

Use Balanced without configuration. Support Minimal and Extended profiles
and explicit category or operation overrides. These engineering defaults
yield to applicable preservation and deletion requirements.

| Category | Minimal | Balanced (default) | Extended |
| --- | ---: | ---: | ---: |
| Debug logs | 1 day | 7 days | 14 days |
| Application logs | 7 days | 14 days | 30 days |
| Failed job diagnostics | 7 days | 30 days | 90 days |
| Completed operation receipts | 7 days | 30 days | 90 days |
| Webhook delivery receipts | 7 days | 30 days | 90 days |
| Security events | 30 days | 90 days | 180 days |
| Audit history | 90 days | 1 year | 2 years |
| Closed incident evidence | 90 days | 1 year | 2 years |

Apply independent lifecycle rules to reconstruction events, financial
records, backups, active incidents, unresolved payments and workflows.
Start completed receipt retention at completion and closed evidence
retention at closure. Reject overrides that break required recovery,
reconstruction, replay safety or mandatory retention and deletion rules.

Separate result retention from duplicate prevention. Keep the minimum
evidence needed to recognize old requests or use verifiably expiring keys.
Longer storage never extends a provider's safe retry window. After result
expiry, reconcile with authoritative records or reject safely. Never treat
a missing result alone as permission to repeat an effect.

Schedule automatic cleanup through Alchemy. Bound batches by tenant,
record failures and outcomes, and expose storage growth in Admin when
installed. With a controlled clock, expire a completed Balanced receipt
after 30 days. Verify no second charge, an unresolved payment remains
available for reconciliation and another tenant's records stay intact.

### SEC-07.2.4 — Sensitive data and incident diagnostics (locked)

Use native Effect logging with SDK-managed filtering. Record approved
operational metadata such as request ID, operation, duration and outcome
by default. Treat business fields, unknown objects, free text and nested
errors as private without requiring model annotations. Only emit explicitly
approved diagnostic fields. Apply automatic secret detection as a second
safeguard. A clean scan never authorizes disclosure.

Filter before persistence or export across managed logs, spans, annotations
and incident reports. Never emit credentials, session cookies, private keys
or raw bodies, even during an incident. If filtering fails, drop unsafe
details. Direct console writes and independent exporters are outside this
guarantee.

Under SEC-06.5, authorize temporary diagnostics for a specific operator,
stage, tenant, operation and duration. Audit who enabled them, why and when
they end. For example, allow a payment investigation to add provider status
and attempt number. Enforce scope on reads and writes. On expiry or
revocation stop elevated collection and access. Retain collected records
under SEC-07.2.3. Keep all ordinary authorization checks active.

Inject synthetic secrets and an unrecognized salary field into a failed
payment. Verify neither reaches local output nor a test exporter. Enable
diagnostics for Acme, verify Globex is unaffected and advance the clock
to confirm collection returns to the baseline.

### PKG-01.10 — Observability through Effect (locked)

Instrument SDK operations automatically using native Effect logging,
tracing and metrics. Apps get local diagnostics without installing a
separate observability package. Record approved operational metadata
under SEC-07.2.4 and measure operation counts, duration and failures.
Keep runtime health checks with the host.

Applications explicitly configure external exporters through Effect
Layers. Apply filtering before export. Keep durable audit history and
SEC-11 security evidence independent of telemetry delivery. Export
failures must never cause a business operation to retry.

In a default build, verify no exporter dependencies load. Follow a failed
invoice payment through a job retry and provider webhook using stable
operation and delivery identifiers. Repeat with a failing test exporter.
Expect the same payment attempts, redacted local diagnostics and intact
security evidence. Verify no private payload reaches either destination.

### SEC-07.3 — Retry authorization and duplicate external effects (locked)

Default user-requested work to the requesting user's authority. An app
may explicitly assign a business obligation such as order fulfillment
to a scoped service identity when accepting the work. Verify that handoff
and retain the initiator for audit. Never switch to a service identity
because a user lost access. Reject work with no valid authority.

Bind each logical effect to its original identity, scope, payload and
stable operation key. Recheck current authority, delegation, target and
business state on resume, before dispatch and before disclosing results.
Deny expired or revoked authority without falling back to broader grants.

Apply SEC-05 on every attempt, including the first. Order revocation
against the irreversible handoff to the provider. A queue reservation,
receipt or earlier authorization check never authorizes a later send.
If the adapter cannot enforce this ordering, reject before dispatch.
If handoff happened first, preserve the receipt and reconcile any
uncertain outcome without resending on revoked authority. Recheck access
separately before disclosing the result.

Coordinate concurrent attempts through durable receipts. Return authorized
completed outcomes without repeating effects. Reconcile ambiguous dispatch
with the provider. Reuse the same provider key and parameters only within
its safe retry window. If safe recovery cannot be established, keep the
outcome unresolved and surface it for investigation. Retry only transient
failures when safe and respect provider limits. Stop on invalid input,
permanent failure or denial. Route suspicious retry patterns to SEC-11.

Pause Sarah's export after the worker checks access but before handoff.
Revoke access and resume. Expect zero provider calls. Repeat on a retry.
Reverse the order by handing off first, losing the response and then
revoking access. Verify reconciliation causes no second send and Sarah
cannot read the result.
Verify a separately authorized fulfillment service can still complete
an accepted order after Sarah leaves. Drop a payment response and race
two retries. Expect one charge or a visible unresolved outcome without
a blind second charge.

### SEC-07.4 — Compensation and erasure during replay (locked)

The app declares how to compensate a completed step. The SDK coordinates
those actions durably when the workflow's failure conditions are met.
Never infer an inverse or overwrite later changes with an old snapshot.
Reconcile uncertain original effects before acting. Give each compensation
its own stable operation key and receipt linked to the original effect.
Apply SEC-07.3 to retries and recheck current scope, business state,
authority and required approvals before execution. Never fall back to a
broader identity. Surface blocked, failed or unresolved recovery to
authorized operators and preserve progress across restarts.

Enforce permanent erasure across SDK-managed projections, search indexes,
caches, subscriptions, delayed deliveries and workflow replay. Reapply
erasure decisions before serving restored backups. If current erasure
state cannot be verified, block affected recovery or disclosure. Keep
soft-deleted records subject to the explicit restoration rules in 03.3.
Historical retention never authorizes republishing erased data. Keep
the erasure storage mechanism open pending Alchemy Domain verification.

After shipment fails, erase the customer and resume recovery twice.
A service with independent authority may refund the original charge and
release the reservation once each without recreating the customer or
sending stale email. Rebuild from older events and restore a backup.
Verify the erased customer stays absent and unrelated changes survive.

### SEC-08.1 — Query depth and total records (locked)

Apply automatic limits to ordinary reads without new query syntax.
Support trusted application profiles and explicit overrides within adapter
capabilities. Clients may request smaller pages but cannot raise ceilings.
Allow separate bounded budgets for authorized streaming and export jobs.

Before dispatch, bound root records, relationship depth and per-parent
loads. Estimate the maximum returned records across the whole request.
Count roots once, multiply along each nested path and add sibling branches.
Reject oversized plans with a typed `QueryBudgetExceeded` failure. Provide
the limiting path and estimate to authorized developers only.

Enforce actual record count, response bytes and elapsed time at runtime
across batches. A small result does not bound work in filters or aggregates.
Preserve 04.7 aggregate semantics. Never silently truncate a requested result
to fit the budget. Use the profiles in SEC-08.1.1.

Verify an ordinary `Contact.with('deals.activities').list()` fits the
default profile. With a test ceiling of 2,000 records, reject 100 contacts
with 50 deals each and 100 activities per deal before database dispatch.
Verify an oversized encoded response fails even with few records.

### SEC-08.1.1 — Context-aware query profiles (locked)

Use Balanced by default for authenticated application and Admin reads.
Use Conservative for anonymous public reads and live queries. Allow
Extended for explicitly authorized reporting jobs. Stream background
exports in bounded batches. Agents inherit the applicable actor and
operation limits. Neither an operator role nor a service identity alone
raises a budget.

| Limit | Conservative | Balanced | Extended |
| --- | ---: | ---: | ---: |
| Default root records | 20 | 50 | 100 |
| Maximum root records | 100 | 250 | 1000 |
| Default related records per parent | 3 | 5 | 5 |
| Maximum related records per parent | 10 | 50 | 100 |
| Maximum relationship depth | 2 | 3 | 5 |
| Total returned records | 500 | 2000 | 10000 |
| Maximum response size | 1 MiB | 2 MiB | 8 MiB |
| Query timeout | 3 s | 5 s | 15 s |

Use default sizes only for omitted limits. Apply all ceilings together.
Model restrictions may narrow limits. Only trusted server configuration
can raise them within adapter capabilities. Benchmark each adapter before
claiming these limits are supported.

For Balanced, 50 contacts with five deals and five activities per deal
allow up to 1,550 records. Adding five comments per activity reaches
7,800 and must fail before dispatch. A root page of ten reduces that
maximum to 1,560. Response size and time limits still apply.

### SEC-08.1.2 — Relationship pagination and completeness (locked)

Use the same plain JSON page for root `paginate()` results and each
loaded to-many relationship, including nested relationships. Keep to-one
results and root `list()` unchanged. Apply profile defaults automatically.

```ts
type Page<T> = {
  items: readonly T[]
  hasMore: boolean
  nextCursor: string | null
}

const contact = yield* Contact.with('deals').find(id)
const titles = contact.deals.items.map(deal => deal.title)
```

Determine completeness independently per parent after authorization and
filtering. Set `hasMore` only when another visible match exists. Return
a continuation cursor exactly when more results exist. An empty page has
empty items, false and null. Request exact totals explicitly under 04.7.

Batch relationship loads across parents. Account for lookahead work in
the query budget. Bind each cursor to its parent, relationship, filters,
ordering and SEC-05 scope and revisions. Recheck access on every page.

With a page size of five, load parents with zero, five and six visible
deals. Only the last gets a cursor. A hidden sixth deal must not change
the second parent's page. Reject cross-parent reuse and revoked access.

### SEC-08.2 — Bulk operation limits and durable imports (locked)

Use the SEC-08.1.1 profiles with separate write limits for create,
update and delete counts, request bytes and elapsed time. Enforce the
limits across the whole logical request, including explicit partial mode.
Reject oversized inputs before mutation. For filtered updates and deletes,
bind the checked target set to the write so concurrent changes cannot
expand it past the ceiling. Explicit `.all()` still obeys the limits.

Batch statements automatically within adapter constraints. Preserve
05.5–05.8 authorization, atomicity, result indexing and retry semantics.
Reject unsupported atomic requests before writing. Never turn an oversized
bulk write into an incremental import without explicit developer intent.

Offer a separate durable background import for large inputs. Stream bounded
batches with incremental commits, stable retry identities, checkpoints,
progress and failure details. Support pause, resume and cancellation.
Recheck authority before each batch and enforce tenant capacity.
See SEC-08.2.2 for the import battery and its entry points.

Verify a 100-contact write split across statements still rolls back when
row 73 fails. Reject an oversized import submitted through `createMany`
without starting a job. Interrupt an explicit background import after a
batch commits and resume without duplicating rows. Revoke access before
the next batch and verify no further writes.

### SEC-08.2.1 — Context-aware bulk write limits (locked)

| Ceiling per logical request | Conservative | Balanced | Extended |
| --- | ---: | ---: | ---: |
| Created records | 100 | 500 | 2,000 |
| Updated records | 100 | 500 | 2,000 |
| Deleted records | 50 | 250 | 1,000 |
| Request payload | 1 MiB | 5 MiB | 10 MiB |
| Execution deadline | 5 s | 15 s | 30 s |

Use Conservative for explicitly permitted anonymous writes and Balanced
for authenticated application and Admin writes. Extended requires explicit
authorization for background work. API keys follow the applicable service
or user and operation policy. Agents inherit the applicable actor limits.
A profile never grants permission. Models may lower or disable individual
bulk operations. Apply the strictest relevant model and adapter limits.

Count direct and cascading mutations across all statements and enforce
each affected operation's ceiling. Bound the entire request by its payload
and deadline. If safe bounds cannot be enforced, reject before mutation.
Return a typed `BulkLimitExceeded` for excess work without exposing hidden
counts or paths. Benchmark each adapter before claiming support.

Verify Balanced admits 500 small creates and rejects 501 before writing.
Reject 100 company deletions cascading to 10,000 contacts. Verify a model
limit of ten deletions rejects eleven even under Extended. Check deadlines
across batches and confirm an atomic timeout leaves no partial writes.

### SEC-08.2.2 — Background import battery and API (locked)

The default import entry point requires no change to the model.

```ts
import { Import, defineImport } from '@ta-sdk/files'

yield* Import.into(Contact, file)
```

Offer `yield* Contact.import(file)` only through explicit typed model
composition. Never patch prototypes or add methods globally. For reusable
business rules, declare an import once and run it from authorized surfaces.

```ts
const ImportContacts = defineImport(Contact, {
  uniqueBy: 'email',
  onDuplicate: 'update',
})

yield* ImportContacts.run(file)
```

All three forms use the same durable execution path under SEC-08.2.
Match exact writable field names by default, validate against model rules
and never silently overwrite duplicates. Explicit updates require current
update authority and tenant-scoped matching. Derive ownership from verified
context. Reject mappings to protected fields. Validate file contents,
bound decompression and reject unsafe formulas. Protect files and failure
reports under scoped access and retention policies.

Reuse database writes, authorization and Alchemy-managed infrastructure.
Generate editable panels for registered imports when Admin is present.
Verify all three forms with equivalent settings produce identical outcomes
and resume without duplicates. Removing Admin must leave imports usable.
Removing the battery must leave ordinary bulk writes usable.

### SEC-08.2.2.1 — Files battery (locked)

Install one optional battery with `ta add files`. This replaces the earlier
standalone import-export package decision. Keep file storage, uploads,
downloads, images, imports and exports in `@ta-sdk/files`. Alchemy owns
the underlying storage infrastructure.

```ts
import { File, Import, Export } from '@ta-sdk/files'
```

Also expose import and export operations through `@ta-sdk/files/transfer`.
Both entry points use the same implementation and permission checks.
Keep format adapters and image processing dependencies optional. Verify
basic file use without CSV, spreadsheet or image processors installed.
Authorize file access, import and export independently. Verify an import-only
user cannot export records through either entry point.

### SEC-08.3 — Active watches and subscription limits (locked)

Keep the native Effect Stream API. When a consumer starts, reserve a
delivery slot against all applicable connection, actor, workspace and
application limits. Also enforce a separate workload budget based on
query shape and refresh strategy. Coordinate admission across connections
so concurrent requests cannot overbook capacity. Return a typed failure
for excess demand without evicting healthy watches or exposing tenant usage.

Automatically share compatible underlying work. Require matching stage,
actor, effective authority, tenant and branch, normalized query, projection,
refresh semantics and applicable revisions. If equivalence cannot be
established, keep watches separate. Account for each consumer's delivery
even when the underlying query is shared. Keep each consumer's lifecycle
and pending snapshot independent under 05.16.5–6.

Recheck authorization before delivery and on reconnect. Clear pending
data on revocation. Release each slot on termination and close shared
work when the final consumer leaves. Bound reconnect backoff and report
suspicious creation patterns under SEC-11. Apply SEC-08.3.1 for counts
and workload calculation.

Start three compatible consumers of open deals. Expect one shared query
and three delivery slots. Interrupt one and verify the others still receive
updates. Verify no sharing across branches, no stale delivery after
revocation and no resources left after the last consumer exits.

### SEC-08.3.1 — Subscription counts and workload (locked)

Default subscription capacity to Balanced. Each live query still uses
Conservative query limits under SEC-08.1.1. Allow trusted overrides within
verified infrastructure ceilings. Benchmark profiles per adapter before
claiming production capacity. Workload units protect resources and carry
no automatic billing meaning.

| Ceiling | Conservative | Balanced | Extended |
| --- | ---: | ---: | ---: |
| Anonymous watches per connection | 3 | 5 | 10 |
| Authenticated watches per connection | 15 | 25 | 50 |
| Watches per actor across connections | 50 | 100 | 250 |
| Watches per workspace | 500 | 2,000 | 10,000 |
| Workload units per actor | 100 | 200 | 500 |
| Workload units per workspace | 1,000 | 4,000 | 20,000 |

Start at one unit for a single record or two for a collection. Add two
per loaded relationship, three per aggregate and two per level beyond
the first relationship depth. Multiply by one for incremental updates,
1.5 for targeted partial refresh or two for full refresh. Round up once.
Account for the actual strategy and recheck capacity on strategy changes.

Count each compatible shared query once for work and every consumer for
delivery. Track actual refresh frequency, database time, bytes, pending
work, reconnects and adapter pressure separately. Coalesce updates within
05.16 guarantees, throttle affected tenants or limit new watches under
pressure. Preserve authorization and correct snapshots.

Verify a collection with two nested relationships costs 8, 12 or 16 units
by strategy. For 100 actors with three tabs and four simple incremental
collections each, expect 1,200 delivery slots. Sharing identical queries
across each actor's tabs reduces workload from 2,400 to 800 units.

### SEC-08.4 — Per-identity and tenant capacity isolation (locked)

Apply hierarchical limits automatically using verified identity, tenancy
and resource placement. Enforce applicable application, infrastructure,
workspace, optional branch, actor and operation ceilings together. Personal
apps work without tenancy. Coordinate shared capacity across workers using
Alchemy-managed infrastructure. Use native Effect concurrency controls
where they can enforce the required scope.

Schedule work fairly across tenants. Lend spare capacity only within hard
ceilings. Adjust new admissions as demand changes and running work finishes.
Reserve bounded capacity for authentication and revocation. Keep runtime
limits independent of billing entitlements and shard placement thresholds.

When saturated, reject interactive work before mutation with typed retry
guidance. Bound queued jobs, pause imports between committed batches and
reject excess new watches while preserving existing delivery guarantees.
Record suspicious repeated demand under SEC-11. See SEC-08.4.2 for scheduling.
See SEC-08.4.3 for capacity policies and billing boundaries.

Saturate Acme's import capacity on a shared shard. Verify Globex can still
read and a security operator can revoke access. Confirm Acme can borrow
idle capacity under its limits and yields slots as other tenants need them.

### SEC-08.4.1 — Resource scope and ownership (locked)

Derive capacity ownership from verified execution context and placement.
For shared work, enforce both the workspace allowance and the actor's
allowance within that workspace. Optional branch limits only narrow access.
Personal work uses the user's allowance without requiring a workspace.
Apply stage, application, infrastructure and operation limits independently.

Keep application-wide abuse safeguards across workspaces, branches,
credentials and connections. Personal keys share the user's allowance.
Workspace keys share the service's allowance in the target workspace.
Credential limits may narrow it. Check both effective actor and executor
for delegation, including the delegation's scope. Attribute queued work
to its bound user or service under SEC-07.3. Constrain support actions
by operator and target scope. Bound anonymous traffic independently.

Give Sarah two concurrent imports in Acme. Start both in Jakarta, switch
to Bandung and retry with another key. Deny a third import even with
free branch capacity. Verify Globex remains available under its separate
allowance unless a shared ceiling or global safeguard applies. Repeat
through delegation and verify neither identity can bypass its limits.

### SEC-08.4.2 — Fair scheduling, priorities and bursts (locked)

Give every eligible workspace weight one by default. Under contention,
share available capacity fairly among active workspaces. Trusted server
policy may set positive relative weights. Redistribute unused shares
within all applicable hard ceilings. Weights guide allocation over time
and do not guarantee a fixed number of simultaneous slots.

Classify work automatically. Protect bounded capacity for authentication,
revocation and incident containment. Prefer interactive requests for low
latency. Schedule jobs, workflows and notifications as background work,
imports, exports and analytics as bulk work, and routine cleanup as
maintenance. Bound queues and give eligible lower-priority work regular
opportunities even under sustained interactive demand. Only trusted policy
can raise priority. Reserve protected capacity for framework operations.

Reclaim borrowed capacity through new admissions as running work finishes.
Yield resumable imports between committed batches. Never interrupt an
atomic commit to reclaim a slot.

Let Acme borrow idle slots, then enqueue Globex work. Verify Globex gains
slots as batches finish and both progress. Repeat with unequal weights
and verify the long-run shares for equal-cost work. Under continuous load,
verify maintenance advances, revocation remains available and a client
cannot promote an import into the protected class.

### SEC-08.4.3 — Capacity configuration and billing boundaries (locked)

Apply Balanced defaults without configuration or billing. Allow trusted
inline overrides and extract reusable named policies when several plans
or operations share limits. Core defines policies and typed failures.
Tenancy resolves scope. Database and file operations enforce limits.
Admin can show the effective limits and their sources. Alchemy manages
the underlying infrastructure.

Billing owns entitlements and commercial quotas. A plan may reference a
capacity policy or supply it inline. Keep permissions, feature rollout,
entitlement, quota, rate, concurrency and scheduling weight independent.
Report the binding constraint with a typed failure. Unlimited purchases
cannot lift operational ceilings. For example, with unlimited monthly
imports, ten workspace slots, eight infrastructure slots and two actor
slots, one actor may run at most two imports when all slots are free.

On downgrade, preserve records and permit authorized reductions. Block
new increases above quota. Recheck queued work before execution and
reduce concurrency at safe boundaries. Keep independently authorized
security and recovery operations available.

Verify inline and named policies give identical results. Remove billing
and verify Balanced still applies absent overrides. Downgrade a workspace
with queued imports and verify no excess work starts or data is lost.

### SEC-08.5 — Cross-store cascade safety (locked)

Keep soft deletion link-preserving under 03.3. For permanent deletion,
derive the full plan from 03.5 relationships and verified placements.
Default to restrict. Validate declared cascade and setNull effects against
each tenant scope, permission, business rule, retention rule, legal hold
and SEC-08.2.1 limit. Offer a read-only explanation for authorized callers.
Hide inaccessible paths, counts and storage details in plans and errors.

Revalidate at execution and guard against concurrent relationship changes.
Proceed automatically only if one atomic commit covers all changes and
events under 05.17.4.7. Otherwise fail before writing with a typed error.
Never start a workflow implicitly.

For eventual erasure, require an explicit durable workflow. Validate the
plan before marking the root pending and blocking new dependent links.
Use Effect to coordinate bounded, idempotent batches on Alchemy-managed
infrastructure. Recheck authority, scope and holds before each batch.
Checkpoint progress, audit sensitive actions and surface terminal failures.
Keep incomplete erasure visible to authorized operators. Finalize only
after all required steps succeed. Never automatically reverse irreversible
deletions. Apply SEC-07.4 on replay. Method names remain open.

Verify deleting a company and its contacts succeeds in one transaction.
Move contacts to an independent store and verify the same request emits
no events and changes neither store. Interrupt explicit erasure after a
batch, retry without duplicate effects and revoke access before the next
batch. Verify new links stay blocked and the company remains pending.

### PKG-01.4 — Authorization ownership (locked)

Core owns permissions, roles, requirement composition, enforcement and
the contract for custom authorization services. Every execution path needs
these checks, including a server-only app with no optional packages.
Use Effect Layers to supply or replace services. Keep the exact helper
names and service signatures open.

Applications decide who receives a grant. Auth verifies identities and
sessions. Tenancy resolves workspace membership and scoped assignments.
The database package enforces record ownership and field rules. The billing
package checks entitlements. The approvals package checks consent. Each
capability contributes its checks through the core contract. Core imports
none of those packages.

For example, an app can use core’s `role(Article.publish)` to define an
editor role and assign it in one workspace. Verify that publishing in
another workspace is denied even when the action is registered publicly.
Registration grants no permission.

Separately, run a standalone action without auth, tenancy or db installed.
Provide verified permission evidence through a test Layer and expect one
successful call. Remove that evidence and verify the handler never runs.
Revoke the grant between enqueueing and execution and expect the same
denial under SEC-09.

### SEC-09 — Composable operation requirements (locked)

Declare requirements on the operation. Keep one-off requirements inline
and extract a named capability when several operations share them. Both
forms use the same declarative checks underneath. Resolve the verified
actor, account and applicable tenant scope on the server. Evaluate every
required condition through Effect before execution and again when queued
work runs. Missing required evidence blocks execution. Keep unavailable
billing evidence distinct from a free subscription.

For example, a CRM export can require a permission and a feature. The
feature declares eligible plans and an optional rollout. A free feature
needs no plan check and a feature without a rollout needs no flag setup.
The following names are illustrative.

```ts
const CanExport = capability(Contact.export, Features.exports)

const exportContacts = action({
  requires: CanExport,
  run: () => Contact.export(),
})
```

Verify that inline `requires: [Contact.export, Features.exports]` yields
the same result. A flag cannot grant an entitlement, a purchase cannot
grant permission and a redirect cannot prove payment. Apply SEC-08.4
capacity limits independently. Disabling a rollout must leave security
checks in force. Revoke any one requirement after enqueueing and verify
the worker produces no export.

### PKG-01.7 — Integrations and webhooks (locked)

Group provider connections, OAuth, synchronization and outbound webhook
delivery in `@ta-sdk/integrations`. Independent subpaths let an app send
signed events without configuring OAuth. Share account mapping, delivery
history and replay checks across providers. Keep subpath names open.

Core owns the inbound verification contract under SEC-09.1. Built-in
batteries and third-party adapters use that contract directly. Verify
billing can receive a valid provider event without installing integrations.
Deliver it twice and expect one committed change. A tampered event must
fail before dispatch.

For example, explicitly bind a customer endpoint and signing credentials
for `invoice.paid`. Verify a signed delivery with no OAuth connection.
Scope delivery identities, receipts and replay authority to the account.
Apply SEC-07.3 on retries and reconcile uncertain outcomes. Revoke access
before a retry or manual replay and verify no request leaves the app.

### SEC-09.1 — Provider verification and webhook authentication (locked)

Enable verification automatically for every registered webhook. Built-in
batteries and custom integrations share a small core contract. A provider
adapter supplies verification and an event schema. Developers select the
integration and declare business behavior. For example, a Shopify order
handler receives a verified, typed order. Billing uses the same contract
internally. No separate webhook package is required.

Derive routing from registered integrations. Use Alchemy for stage-scoped
secret bindings, endpoint infrastructure and supported provider registration.
Surface outstanding manual registration in `ta verify`. Missing required
credentials block deployment and stop the affected handler at runtime.
Keep local fixtures explicitly enabled and isolated from production.

Bound payloads, preserve original request bytes and use provider-native
verification where available. Apply supported freshness checks or require
alternative replay safeguards. Validate events with Effect Schema before
dispatch through Effect. A verified sender alone establishes neither tenant
identity nor payment authority. Payment handlers cannot opt out. Audit
rejections and signal suspicious activity under SEC-11 without logging
secrets or raw sensitive payloads.

Verify a valid delivery reaches the typed handler. Alter the body, remove
credentials, submit a signed malformed event or use a development fixture
in production. Each must fail before the handler or any business mutation.
Rotation and freshness details follow in SEC-09.1.1 and SEC-09.1.2.

### SEC-09.1.1 — Webhook secrets and rotation (locked)

Derive isolated bindings for each application, stage, provider and
endpoint through Alchemy under SEC-06.3.3.1. Use distinct secrets even
when stages share a provider account. Never fall back across endpoints
or stages. Separate runtime verification from rotation authority.

Monitor expiry where available and recommend rotation automatically.
An authorized operator initiates rotation. Apply existing production
approval and authentication rules. Coordinate provider changes through
the adapter, infrastructure through Alchemy and workflow steps through
Effect. Show redacted status, last verification and outstanding manual
steps when automation is unavailable. CLI names and unattended scheduling
remain open.

For planned rotation, automatically allow bounded overlap where supported.
Confirm the replacement itself verifies a delivery at the deployed endpoint
before retiring the old key. A successful request signed by both keys is
insufficient unless the verifier confirms the replacement matched. If
verification fails, alert the operator and never extend acceptance beyond
the deadline. Without overlap, follow the provider's cutover procedure.

For compromise, immediately deny the old key across verifiers, invalidate
cached acceptance and revoke it at the provider. Block affected deliveries
where safe verification cannot be established, even without a replacement.
Track incomplete containment under SEC-11. Verify recovery and reconcile
missed events. Audit both paths without recording keys or signatures.

Test a planned rotation with a stale deployment that accepts only the old
signature. Verify it cannot report completion. Repeat with a new-key match,
then reject the retired key. Test emergency revocation on a warm worker
and reject a staging delivery at the production endpoint.

### SEC-09.1.2 — Webhook freshness and provider safeguards (locked)

Use provider-native defaults automatically. Adapters declare which
delivery timestamps and event identifiers the signature covers and
whether retries receive fresh signatures. Enforce bounded age and future
clock skew for signed delivery timestamps. Never substitute event creation
time or an unsigned header for authenticated delivery time.

Check durable receipts using authenticated event identities where available.
Otherwise derive replay safeguards from authenticated content. An unsigned
delivery ID is supplementary. A payload fingerprint alone proves neither
freshness nor a distinct business event. SEC-09.3 covers deduplication
and ordering.

Built-in operations declare their risk. Require elevated verification for
paid activation, refunds, privilege grants and credential changes. Developers
declare sensitive custom operations explicitly and may strengthen defaults.
If freshness evidence is insufficient for elevated work, independently
confirm the change with the provider before acting. Defer or reject when
confirmation is unavailable. Block registration when no safe verification
path exists. Show adapter capabilities and missing safeguards in `ta verify`.

With a controlled clock, reject a captured request outside tolerance and
an excessively future signature. Admit a freshly signed retry of an older
event to receipt checks without repeating its effects. For a provider
without signed delivery time, verify that changing an unsigned header
cannot authorize a replay or bypass required confirmation.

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

**Built: reading and changing. The rest is open.** A workspace is the tenant boundary. Inside it, the records of a model that
links to itself form a tree, and a role can hold in one branch of that tree: one record and
everything below it, at any depth. Each model names the link that decides:

```ts
import { belongsTo, itself, model, text } from '@ta-sdk/db'

export const Unit = model('Unit', {
  name: text.editable(),
  parent: belongsTo(itself).nullable().default(null).editable(),
}).access({ within: 'parent' })

export const Project = model('Project', {
  title: text.editable(),
  unit: belongsTo(Unit).editable(),
}).access({ within: 'unit' })
```

It replaces `.scope(Branch)` and the ownership keys of a child scope, which the examples under 02 and the rules
02.6 and 03.1 still show.

Somebody with a role in Berlin sees and changes exactly the projects that
`Project.where({ unitId: { within: berlin.id } })` finds. For them nothing else exists. Without `within`, a role covers the
whole workspace.

**Declaring it.** The link must be readable, and lead to its own model or to a tree that has `.access` itself.
The app refuses to start otherwise, and for a unique field on such a model, because a clash would tell about
another branch. A model without `.access` belongs to the whole workspace, and is closed to a role in one branch.

**Access.** `AccessEvidence` gives the grants for the whole scope and those for each branch, on every call.
`Access` works out for each operation which branches it may use, and only it sets `within` on the actor. A
branch counts when its grants, with those for the whole scope, cover everything the call needs. Grants
of two branches never add up. An operation whose own grant is held for the whole scope is never narrowed, and fails with
`AccessDenied` when another grant it needs is held only in a branch. An operation that does not say it follows branches (`FollowsBranches`) is refused, also one that an
app writes itself.

**Isolation.** Every read and every command takes its scope and branches from one place, `packages/db/src/reach.ts`: lists, counts, sums, text
search, pages, streams, `find`, deleted records and related ones. A record outside the branch gives the same answer as
an ID that never existed, in the database, over HTTP and over MCP. A `within` filter passes only through records the caller sees.
A visible record still holds the ID of a hidden one it links to, and loading that gives `null`, so the type of a link
to such a model always includes `null`.

**Revocation.** Roles and the tree are read in every call, so a moved unit or a lost role counts from the next one.
A cursor is bound to the branches it was made for (SEC-05). A stream asks again for every 250 records, and ends there.

**Changes.** A command on a record outside the branch fails with `NotFound`, before its revision or its receipt is looked at.
A move needs the operation at both ends: a caller with only the first gets `MissingReference`, and so does one who
creates a record outside, links to one, or leaves the deciding link empty. A link that the record already has may stay. The links are checked inside
the write, so a tree that changes meanwhile lets nothing out or in. A move, a new link and a delete for good depend on other records,
so inside the write they also check that the record is still the caller's. Every other change counts as made at its first check. The record at the top of a branch can be edited, but only a
role above it moves, deletes or restores it, and others get `AccessDenied`. `StillReferenced` names only models with a
record in the branches that allow the delete, whether or not the caller may read those models.

**Repeated commands.** A stored receipt is answered only to a caller who still reaches the record, and everybody else gets `NotFound`, also
from another workspace. Once a record is gone for good nothing tells its branch, so a role in one branch
then gets `NotFound` too, also when it repeats the delete itself. No app can send a command ID yet, so a create does not list this `NotFound`.

**Giving it.** `Auth.addMember({ personId, workspaceId, role, within })` of `@ta-sdk/auth` gives such a role, and
`Auth.removeMember` takes it back. `AddMember` and `RemoveMember` do the same for a page (SEC-06.2). None of them looks `within` up: an ID of nothing, or of another workspace, covers nothing.

**Pages.** The outline of an operation names the link that decides (`within`), and nothing for a model that is closed to a
role in one branch. `useOffered(model, record)` in `@ta-sdk/react` gives the model with only what this person may do to that
record. It may offer too little while it reads which records are below a branch, and never what it knows is refused. The
server decides on every call.

**Not built.** Unique values in each branch. Following the
tree through another record, such as a comment through its project, is not planned: the comment needs its own link.
A transfer that changes a record in each of two branches will need permission at both ends, and commits both sides or neither. Watches and
queued work will have to stop when a branch is lost, also when no record changed.

**Verified** by `reach.test.ts`, `reach-changes.test.ts` and `host.test.ts` in `packages/db/test`, `packages/interop/test/reach.test.ts`, and with real sessions by `branch-role.test.ts` in `packages/auth/test` and `packages/interop/test`, on SQLite and local D1. `members.test.ts` and `members-d1.test.ts` in `packages/auth/test` cover who may give and take back roles, also two owners who remove each other at once. `offered.test.ts` in
`packages/react/test` and `buttons.test.ts` in the example organisation compare the offered buttons with the server's answers. Every
operation that `inspect` lists runs against a record inside the branch, one outside and an ID that
never existed. The last two answers must be equal, and an operation without an expected answer fails the test.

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

## Shared approvals

### APPROVAL-01 — Action requirements and reusable policies (locked)

Use the optional `@ta-sdk/approvals` package independently of Billing and
Admin. Attach review to a named action (05.9) so each operation can declare
its own requirement. A reusable policy expresses the same requirement
across actions. Keep the operation and its review rule visible together.

Use DECL-04.1 for a direct reviewer selector and a reusable policy.
The application chooses the business states under APPROVAL-01.2.

```ts
const Leave = model('Leave', leaveFields).use(approvable).actions({
  schedule: {
    approval: leave => leave.employee.manager,
    set: { status: 'scheduled' },
  },
})

const purchasing = approval({ by: DepartmentHead })
const Order = model('Order', orderFields).use(approvable).actions({
  issue: {
    approval: purchasing,
    set: { status: 'issued' },
  },
})
```

Require the approvable capability for model approval behavior, including
generated review actions. Keep history separate from application records.
Applications need no approval columns. Preserve explicit API registration
and prevent direct writes from bypassing review.

Support `yield* Approval.request(...)` inside advanced Effect workflows.
Persist the request and continuation through durable execution using
Alchemy Domain. Resume from the recorded step after restart without
repeating earlier effects. All forms use the same authorization, audit,
scope and retry rules. Approval never grants missing operation permissions.

Bind the decision to the exact operation and inputs. Wait before applying
the protected change. Recheck authority, record revision and business
conditions before execution. Require fresh review after material changes.

Verify leave stays unapproved and an order stays unissued while pending.
Restart during review, approve and retry delivery. Expect one change per
operation. Change the order amount before execution and verify the old
approval cannot issue it. Repeat with Admin and Billing absent.

### APPROVAL-01.1 — Approval vocabulary and boundaries (locked)

Keep the APPROVAL-01 declarations. Derive a review from the protected
action and its rule without requiring an application-specific review model.
The four concepts in `@ta-sdk/approvals` distinguish the consent required
from the responses received.

- A policy describes when review is needed and whose consent counts.
- A request identifies one proposed operation, its scope, requester,
  relevant inputs, record revision and applicable policy revision.
- A requirement states what consent this particular request needs.
- A decision records one reviewer's response to the request and the
  requirement it addresses. Derive the overall outcome from the rules
  and responses. An individual approval may leave the request pending.

The application owns the business record and action. Reviewers are
existing identities acting in context. Resolve eligibility through the
policy and current permissions. The execution layer owns attempts and
retries. Keep these responsibilities distinct
without requiring separate tables or developer declarations for each.

Verify a purchase order requiring a department head and Finance. After the
first approval, show one decision and one outstanding requirement. After
both approve, show two decisions and a satisfied request.
Verify the same vocabulary covers leave without a purchasing dependency.

### APPROVAL-01.2 — Business records and review lifecycles (locked)

Keep business state independent of review state. Each protected action
defines its own business change and has its own review requests. Pending,
rejected, withdrawn or expired requests leave that change unapplied.
Approval permits execution after revalidation. Only successful execution
applies the change. Preserve prior decisions through failures, reversals
and subsequent requests. Require fresh review for material changes.
Never let a generic update bypass a protected action.

Use `.use(approvable)` for explicit action policies. Configure a default
submission with `.use(approvable({ by }))` to supply submit and withdraw
without requiring a business status field. Both forms support action-specific
rules. Keep the default review independent of reviews for other actions.

```ts
const Leave = model('Leave', leaveFields)
  .use(approvable({ by: leave => leave.employee.manager }))
  .actions({
    extend: { approval: HR, set: ['end'] },
  })
```

Expose singular `leave.approval` only for an unambiguous default review.
Derive its status and timestamps from that process. Show draft before
submission. Support pending, approved, rejected, withdrawn and expired
review states. Use `leave.approvals` for authorized pending requests,
history and operation-specific lookup by typed reference such as
`Leave.extend`. An extension must never replace the default review.

Verify that scheduling leave and then requesting cancellation keeps leave
scheduled throughout cancellation review. Reject cancellation and confirm
the original approval remains intact. Approve a new cancellation request
and execute it successfully. Expect cancelled leave and all three reviews
in history. Repeat a default submission on a model without a status field.

### APPROVAL-01.3 — Approval outcomes, execution and retries (locked)

Automatically resume the protected operation once all required consent
is recorded and current checks pass. Allow an action to require an
authorized manual release instead. Keep the same checks in both modes.
For example, issuing an order resumes after Finance approves by default.
With manual release the order waits for an authorized start.

Track approval and execution independently. Use the shared durable runtime
and Alchemy Domain continuation for attempts, recovery and audit. Reuse
the logical operation key and receipts under 05.8 and SEC-07.3. Allow
action-specific or reusable retry policies within those safeguards.
This keeps ordinary actions free of custom orchestration.

Recheck authority, inputs, revision, business conditions and approval
validity on resume and before irreversible steps under SEC-04. Stop on
denial. Require fresh consent when the approved intent changes materially
or required consent expires or becomes invalid. A transient failure alone
does not require another vote. Preserve the decision even if execution
fails. Allow authorized inspection of attempts and safe manual retries.

Verify a restart after a transient pre-dispatch failure resumes once
without another vote. Race two manual starts and expect one issuance.
Lose the supplier response after dispatch and reconcile before retrying.
If safe recovery cannot be established, show an unresolved execution
and preserve approval without resending. Change the amount before
release and verify the old approval cannot issue the order.

### APPROVAL-01.3.1 — Caller result during review and execution (locked)

Infer `Operation<T>` from an action that declares approval, even when
a conditional rule skips review. Ordinary actions still return `T`.
Derive `T` from DECL-03.2, including authorized projections, custom
results and void. This keeps the call site stable across policy outcomes.

Return promptly with an operation identity and authorized review and
execution information. Use a discriminated union with narrowing helpers.
Distinguish pending review, approved work awaiting release or execution,
unresolved execution and terminal outcomes. Only successful completion
exposes the business result. Preserve typed failures independently.

```ts
const result = yield* article.publish()
if (result.pending) return result.approval
if (result.completed) return result.value
```

Inside a durable workflow, explicitly await completion with
`const published = yield* result.wait()`. Resume by operation identity
after restart. Recheck access before returning the result. Rejection,
withdrawal, expiry and terminal execution failure yield typed failures.
Keep unresolved dispatch visible until reconciled.

Verify a conditional refund returns the same operation type above and
below the review threshold. Reject access to the value while pending.
With `output: false`, verify the operation remains inspectable and a
successful wait returns void. Restart during review and verify the next
workflow step runs only after successful execution.

APPROVAL-01.3.2 remains open. Compare queued jobs and durable workflows
before deciding which parts of this contract belong across the SDK.

## Background execution

### PKG-01.6 — Core declarations and optional runtime adapters (locked)

Keep everyday declarations together. Import shared queue policies and
explicit steps from the execution subpath when needed.

```ts
import { job, workflow } from '@ta-sdk/core'
import { queue, step } from '@ta-sdk/core/execution'
```

For example, start with the default queue for Welcome in EXEC-02.1.
To share a delivery limit, supply a named queue as in EXEC-01. Keep
`Welcome.dispatch(input)` unchanged. Use explicit steps under EXEC-02.2
when the runtime cannot safely infer a checkpoint.

A CRUD app must build and run without queue or workflow drivers. Verify
that importing core and declaring a job provision nothing. Bind optional
runtime adapters through Alchemy. Reject a missing binding before dispatch
or provider changes and identify the job and binding in the diagnostic.

Leave adapter packaging and repeated step identity (EXEC-02.3) open.
Test native Alchemy Domain subscriptions, delivery, replay, versioning
and outbox needs before adding an SDK event API or package.

### EXEC-01 — Job dispatch and queue selection (locked)

Dispatch through the job. Derive a default queue when the developer
omits one. Allow multiple jobs to reference a named queue to share
delivery, retry and concurrency policies within SDK safeguards.
Keep Alchemy responsible for provisioning and binding infrastructure.
Applications can isolate workloads without changing their callers.

```ts
const SendEmail = job({ run: sendEmail })
yield* SendEmail.dispatch(input)
```

To share a queue, change only the declarations.

```ts
const Emails = queue({ concurrency: 50, retries: 3 })
const SendEmail = job({ queue: Emails, run: sendEmail })
const SendInvoice = job({ queue: Emails, run: sendInvoice })
```

Verify dispatch without queue configuration. Move both jobs to Emails
and confirm the same calls respect one shared concurrency limit across
both handlers. Preserve tenant scope and delivery identity on retries.
The example values are application choices. Physical queue layout,
provider mappings and result contracts remain open.

### EXEC-02.1 — Effect visibility in jobs and workflows (locked)

Keep everyday handlers enjoyable to read and write. Pass an existing
Effect-returning function directly to `run` for a single operation.
Use `*run` and `yield*` by default to compose operations. Allow native
Effect functions and combinators wherever they make the behavior clearer.
A simple handler needs no explicit Effect import or runtime setup.

```ts
const Welcome = job({ run: sendWelcome })

const Onboard = workflow({
  *run(input) {
    const user = yield* registerUser(input)
    yield* Welcome.dispatch({ userId: user.id })
  },
})
```

Use the same DECL-02 execution contract throughout. Preserve inferred
inputs, results, typed failures and service requirements. Keep direct
async handlers deferred. Generator syntax alone gives no replay guarantee.

Verify a developer or coding agent can add a second operation by changing
only the handler when its public contract stays the same. Exercise both
forms with the same typed failure and required service. Check that a
failure in registration prevents welcome dispatch.

### EXEC-02.2 — Durable workflow steps (locked)

Automatically checkpoint supported SDK operations when the runtime can
identify the invocation across retries and safely recover its result.
Keep routine calls readable. In Onboard, a registered customer command
and the welcome dispatch can each supply their own durable boundary.
A plain function name or a `yield*` expression alone is insufficient.

Allow an explicit named step even for a supported operation. Use inline
steps for one-off integrations and reusable steps for shared behavior.
Both follow the same recovery rules. Illustrative alternatives follow.

```ts
yield* step('sync-hubspot', () => hubspot.sync(customer))
```

```ts
const SyncHubspot = step({ run: syncContact })
yield* SyncHubspot(customer)
```

Leave deterministic calculations free of checkpoints. Require explicit
identity where inference is ambiguous. For external effects, require a
safe retry or reconciliation contract under SEC-07.3. A step name alone
cannot establish whether a remote write succeeded.

Restart Onboard after registration and before dispatch. Verify one
customer and one logical welcome delivery. Lose an acknowledgement
after a remote write in each explicit form. Verify reconciliation or
a visible unresolved outcome without blind replay. Keep invocation
identity and repeated calls open under EXEC-02.3.

## Billing, subscriptions and usage

`@ta-sdk/billing` should let an app answer three questions for a personal account or workspace. What plan is active? What does it allow? Which verified change explains the answer?

### PKG-01.2 — Billing exports (locked)

Ship entitlements and metering in `@ta-sdk/billing` so developers can
discover common primitives together and install one compatible version.
Export common primitives at the root. Put specialized operations under
`@ta-sdk/billing/entitlements` and `@ta-sdk/billing/metering`.

For example, an app can declare a free plan at the root, issue a custom
grant through the entitlements subpath and reconcile usage through the
metering subpath. The following names are illustrative.

```ts
import { plan, entitlement, meter } from '@ta-sdk/billing'
import { grant } from '@ta-sdk/billing/entitlements'
import { reconcile } from '@ta-sdk/billing/metering'
```

Keep each capability usable independently. Imports must never initialize
a payment provider. Verify the example type-checks without a provider and
a free grant works without checkout. Record usage without collection and
replay the same event. Expect one ledger entry and no charge. Deny an
export when the caller lacks permission or a required rollout flag is off,
even with an active entitlement.

### BILL-01 — Billing accounts and billable models (locked)

A billing account represents a commercial relationship between one seller
and one payer. These roles belong to the relationship. An agency can pay
a gateway for inference and sell that same service to its own customers
through separate accounts.

Use the optional billing battery to declare payer eligibility on a model.
By default the application sells to the verified billable instance, which
also receives the benefit. Derive the relationship from server context.
Require an explicit authorized choice when the relationship is ambiguous.

```ts
import { billable } from '@ta-sdk/billing'

const Workspace = model('Workspace', { name: text() }).use(billable)
```

This declaration alone grants no billing authority, records no usage and
creates no charge. Keep pricing, metering, entitlements and collection
independent. Use Alchemy Domain internally. The explicit relationship
API remains open. Use the capability mechanism in 05.9.1.

Verify an ordinary workspace resolves the application as seller and itself
as payer without additional wiring. In a reseller fixture, verify the
agency pays upstream and sells downstream. Resolving either account must
leave the other unchanged and produce no financial effects.

### BILL-02 — Beneficiaries and consumption attribution (locked)

The payer funds consumption. A beneficiary receives a commercial benefit.
Record who consumed it, which credential they used where applicable, and
which scope the usage counts toward. Derive these roles automatically
from verified context only along declared, authorized billing scopes.
A model relationship alone grants no spending rights. Reject ambiguous
payer selection before consumption.

Allow explicit sponsorship with optional budgets. Require explicit
authorization across workspaces. Sponsorship grants only the specified
commercial benefits and conveys no tenant data access. Recheck before
new consumption, including queued work. Revocation stops new sponsored
usage. Preserve the original payer, beneficiary, consumer and attribution
on historical usage even after membership or sponsorship changes.

A budget caps spending over a period without reserving funds. Quotas
limit measured units. Enforce the available balance where applicable
and every relevant spending ceiling together, accounting for concurrent
requests and outstanding reservations. Child limits may sum to more
than the parent limit. Reject work if the limits cannot be enforced.

Verify two API keys with room under their individual limits compete for
the last $5 of Engineering's $70 monthly budget. With sufficient workspace
funds, at most one $4 request may proceed. Revoke sponsorship and verify
new work stops, historical usage stays attributed and the sponsor gains
no access to the beneficiary's records.

### BILL-03 — Products, prices and plans (locked)

Start SaaS catalogs with `plan()`. Derive the product and recurring prices
from inline terms. Allow product-first catalogs for one-time purchases
and metered services without requiring a plan or subscription.

Use one composable catalog underneath both styles. A product identifies
what is sold. A price defines the commercial rate. A meter defines what
is measured. A plan bundles offers, benefits and limits. Developers can
extract reusable `product()`, `price()` and `meter()` declarations as
the catalog grows. Support custom billing intervals and trials as explicit
terms. Keep allowance resets independent of billing intervals.
See BILL-03.1 for money. Schedule and trial rules remain open.

Use Alchemy Domain for catalog identity and decisions. Resolve provider
resources through Alchemy per stage. Verify that extracting inline prices
from a monthly and yearly plan preserves catalog identity and existing
subscription terms. Preview any changes before applying them. Verify a
standalone inference product can price input and output meters separately
without creating a subscription.

### BILL-03.1 — Money and currency helpers (locked)

Represent money as a typed amount paired with a currency. Provide currency
helpers and a general constructor for dynamic currencies. Use decimal
strings for fractional input and explicit integer constructors for minor
units. For example, `usd('29.99')`, `money('29.99', 'USD')` and
`usd.minor(2999)` represent the same amount. Minor unit scales depend on
the currency. Reject mixed-currency arithmetic without explicit conversion.

Preserve exact values through calculation, accumulation and serialization
across JSON, database adapters and Alchemy Domain events. Round only at
declared commercial boundaries. Validate provider constraints before
payment execution. See BILL-03.1.1 for accepted inputs. Rounding, conversion
and encoding follow separately.

Verify the three USD forms compare equal after a round trip. At USD 3 per
million tokens, 2,500 tokens cost USD 0.0075. Verify four such requests
total USD 0.03 before settlement. Reject adding USD to IDR.

### BILL-03.1.1 — Money inputs and Effect arithmetic (locked)

Accept safe integer numbers, bigint integers, plain decimal strings and
native Effect BigDecimal values in major units. Accept only safe integers
or bigint in explicit minor-unit constructors. Convert bigint directly
without passing through a JavaScript number. Use Effect BigDecimal for
exact decimal operations. Preserve exact rates when division would round.
A supplied BigDecimal retains the value the caller constructed.

Validate with Effect Schema before decimal conversion. Reject fractional
or unsafe numbers, non-finite values, empty strings, grouping separators
and exponent notation. Fail invalid catalog declarations during validation.
Return typed errors for dynamic input and suggest the decimal string form
for fractional numbers. Use compile-time checks where possible.

Verify `usd(29)`, `usd(29n)`, `usd('29.00')` and `usd.minor(2900n)`
agree. Preserve `9007199254740993n` exactly. Reject its rounded number
conversion, `usd(0.1 + 0.2)` and `usd('')`. Adding `usd('0.1')` to
`usd('0.2')` must yield exactly `usd('0.3')`.

### BILL-03.1.2 — Exact accumulation and rounding boundaries (locked)

Apply defaults by operation without requiring application configuration.
Preserve quantities, rates and pricing revisions. Keep exact ratios for
non-terminating rates. Accumulate usage, accruals and prepaid balances
without intermediate rounding. For identical linear terms, splitting or
batching requests must preserve the total. Explicit per-request fees
follow their declared terms.

Reserve enough to cover maximum exposure. At invoice finalization apply
the declared invoice policy. At collection validate provider precision
without silently changing the agreed amount. Base refunds on the original
settlement. Record rounding adjustments explicitly and keep display
formatting independent of financial state. Reject unsupported precision
before financial effects. Keep results deterministic across retries,
runtimes and storage adapters. See BILL-03.1.2.1 for rounding modes.
See BILL-03.1.2.2 for remainders. Resource limits remain open.

Verify three requests at USD 1 per three requests accrue exactly USD 1.
At USD 3 per million tokens, four requests of 2,500 tokens must match
one request of 10,000 tokens at USD 0.03. Replay one receipt and verify
the total stays unchanged.

### BILL-03.1.2.1 — Rounding modes and automatic defaults (locked)

Derive rounding from the operation. Use native Effect BigDecimal rounding
modes and fall back to `half-even` when rounding is required and no more
specific rule applies. Keep accrual exact. Round a positive reservation
up only when necessary to cover maximum exposure at the available scale.
Finalize invoices under the applicable policy and collect the agreed
payable amount. Reverse the original collected amount for a full refund.
Allocate partial refunds deterministically within the refundable balance.

Honor mandatory financial and contractual constraints first. Resolve
applicable commercial terms, product or plan overrides, application policy
and SDK defaults in that order. Reject incompatible provider constraints
and overrides that weaken spending safeguards. Expose the effective mode,
scale and source. Record the applied policy, scale and adjustment for
deterministic replay even after policy changes.

At two decimal places, verify USD 1.225 becomes 1.22 and 1.235 becomes
1.24 under the fallback, with symmetric negative results. Change the
default and verify replay and a full refund use the original evidence.

### BILL-03.1.2.2 — Fractional remainders and carry-forward (locked)

Keep prepaid balances exact. Automatically carry signed remainders across
eligible metered periods when the commercial terms allow it. Add the prior
remainder to new usage before finalization. Subtract the finalized amount
from that sum to get the next remainder. A positive remainder represents
unbilled usage. A negative remainder favors the customer.

Scope remainders to the billing relationship, currency, recipient and
compatible terms. Allow explicit settlement policies within those bounds.
For independent or final settlements, support a recorded rounding adjustment
instead of carry-forward when permitted. Never silently discard differences
or both adjust and carry the same amount. Preserve historical evidence.

Commit invoice finalization and the remainder update atomically under one
stable settlement identity. Retries reuse the recorded result. A finalized
amount awaiting collection stays separate from fractional remainders.
See BILL-03.1.2.2.1 for collection minimums. Closure rules remain open.

Under half-even rounding to cents, verify successive USD usage amounts
of 1.2345, 1.2345 and 1.2310 yield invoices of 1.23, 1.24 and 1.23 with
remainders of 0.0045, -0.0010 and zero. Retry the second finalization and
verify no duplicate carry. Check a different payer cannot consume it.

### BILL-03.1.2.2.1 — Minimum thresholds and deferred collection (locked)

Collect on the agreed schedule by default. Automatically enforce applicable
provider minimums for the payment method and currency. Allow a preferred
commercial minimum and a maximum delay where terms permit deferral. Derive
these from the agreement or explicit configuration. No universal amount
or waiting period applies. Collect prepaid funds at top-up and deduct usage
from the internal balance.

At an authorized collection opportunity, combine only compatible outstanding
obligations. A configured deadline runs from the oldest eligible unpaid
amount. At expiry, waive the preferred minimum only. If the provider still
cannot collect, surface the unresolved balance and require an authorized
fallback. Never inflate, silently forgive or duplicate an obligation.

Keep finalized invoices and outstanding amounts separate from fractional
remainders and payment attempts. Expose the effective constraints, source,
oldest balance and reason for deferral to authorized callers. Reconcile
uncertain attempts before resubmitting and preserve the payment identity.

With a USD 1 minimum and no earlier deadline, verify scheduled amounts of
USD 0.30, 0.45 and 0.40 lead to one USD 1.15 collection. Simulate a timeout
and verify no duplicate request under a new identity. With a controlled
clock, verify a deadline below a hard minimum surfaces the unpaid balance.

### BILL-03.1.2.2.1.1 — Early collection and spending thresholds (locked)

Keep scheduled collection as the default. Enable fixed or progressive
early thresholds only under explicitly authorized commercial terms.
No SDK amount applies by default. At a crossing, collect the eligible
outstanding amount within the agreement. Preserve ordinary billing anchors
and allowance resets. Advance progressive thresholds only on confirmed
eligible payments. Preserve the applied policy and collection history.

Coordinate scheduled and early triggers automatically. Atomically assign
each eligible obligation to at most one active collection attempt. Pending
amounts still count toward exposure. Reconcile uncertain outcomes before
retrying. Send confirmed failures through payment recovery. Crossing the
same threshold again cannot create a fresh attempt for unresolved debt.

Verify a USD 30 request takes USD 490 past a USD 500 threshold. Race the
scheduled and early triggers and verify one USD 520 attempt. Add USD 40
while pending. Exposure is USD 560 and only USD 40 is unassigned. A timeout
must neither duplicate collection nor advance a progressive threshold.

### BILL-03.1.2.2.1.2 — Credit limits and outstanding exposure (locked)

Count unpaid obligations, uninvoiced usage and open reservations once
each, less applicable confirmed credits. Pending collections remain in
unpaid obligations. Atomically check and reserve maximum exposure before
new spending. Honor bounded reservations already granted. Recheck queued
work on execution and long-running work at safe boundaries.

Without explicit grace, restrict affected paid access when its agreed
coverage ends. Accept `grace: '7 days'` as shorthand for continuing
eligible existing access for that duration. Support progressive access
restrictions and explicit, bounded spending allowances. Grace grants no
extra credit or automatic metered spending. Enforce the lowest remaining
allowance across grace, credit, budgets and other applicable limits.
Keep independent permissions and capacity controls in force.

Distinguish confirmed failures from uncertain outcomes. Reconcile unknown
payments. Retries cannot restart grace. Verify recovery and current
authorization before restoring paid access. Preserve authorized sign-in,
security, account recovery and payment remediation. Expiry never deletes
customer data. See BILL-03.1.2.2.1.2.1 for eligibility.

With USD 560 outstanding including USD 520 pending and USD 100 reserved,
verify a USD 1,000 limit leaves USD 340. With USD 32 consumed from a USD 50
grace allowance, only USD 18 remains. Race two USD 12 reservations and
verify at most one succeeds. Repeat without grace spending authority and
verify both fail while an authorized user can update the payment method.

### BILL-03.1.2.2.1.2.1 — Grace periods and eligibility (locked)

Grace requires an explicit policy. By default, a previously paid subscription
qualifies on confirmed renewal failure. First-payment failure, trial expiry,
voluntary cancellation and exhausted prepaid funds grant no automatic grace.
Allow declarative eligibility rules and custom Effect policies. Reconcile
uncertain provider outcomes separately. They cannot establish a failure.

Issue at most one automatic grant per qualifying unpaid obligation through
an atomic Alchemy Domain decision. Persist the account, subscription,
obligation, policy revision, reason, start and deadline. For renewals,
anchor grace to the end of paid coverage. Early attempts cannot shorten
coverage. Late delivery cannot move the deadline. Retries, payment method
changes and subscription recreation cannot renew the same grant.

Enforce expiry at execution even if scheduled work is delayed. Require
explicit authority and a reason for bounded extensions. Audit the actor,
timestamp and old and new deadlines. Extensions grant no extra spending
allowance or credit. Expose eligibility evidence to authorized operators.

With a controlled clock, fail a renewal three days before coverage ends.
Deliver the failure twice after coverage ends. Verify a seven-day policy
expires seven days after coverage ended, including with the expiry worker
paused. Reject an unauthorized extension and verify a retry cannot revive
expired access.

### BILL-03.1.2.2.1.2.2 — Progressive restrictions and recovery (locked)

Duration-only grace preserves eligible existing access until its deadline,
then restricts affected paid capabilities. Support optional staged profiles
anchored to the original grace start. Resolve the active stage at execution
even when a worker is late. Explain the profile, source, deadline and
denied operation to authorized callers.

Full preserves existing benefits within financial limits. Read-only allows
authorized reads and blocks ordinary mutations. Restricted retains eligible
free capabilities. Suspended blocks ordinary business operations. Preserve
authorized sign-in, security, account recovery and payment remediation
throughout. Never delete records for payment failure.

Apply profiles through SEC-09 requirements. Built-in and custom profiles
can only narrow authority. Derive standard operation effects and require
classification for ambiguous custom actions. Recheck live visibility,
queued jobs and resumable work at safe boundaries. Reconcile existing
external obligations. Skip missed external effects by default.

After verified payment and reconciliation, automatically recompute current
entitlements and permissions. Preserve cancellations, revoked roles and
independent fraud or security suspensions. Resume only eligible work.

Verify a three-day full stage followed by four read-only days blocks edits
at day three and restricts paid reads at day seven with workers paused.
Revoke an admin role during grace. Recover payment and verify eligible
edits resume without restoring that role or sending missed emails.

### BILL-03.1.2.2.1.2.3 — Payment retries and dunning (locked)

Prefer verified provider-managed recovery where enabled. Support inline
and reusable dunning policies, including explicit SDK-managed schedules.
Do not impose a universal retry schedule. Resolve one retry owner per
payment obligation and one sender per reminder and channel. Block conflicting
automation when ownership is uncertain. Explain ownership, failure class,
attempts and the next known action to authorized operators.

Use durable workflows for SDK schedules. Anchor retry offsets to the original
qualifying failure. Apply SEC-07.3 to technical retries. Reconcile uncertain
outcomes before any new attempt. Retry confirmed failures only when eligible
under provider rules and current authority. Stop on prohibited declines and
request customer action when required. Preserve redacted recovery evidence.

Recheck the obligation, authority and recipient before each applicable
dispatch. Never disclose billing details to unauthorized members. Stop
pending recovery after verified payment and reconcile in-flight effects.
Retries cannot reset grace. Exhaustion never automatically forgives debt.

Verify provider retries and SDK reminders can coexist. Enable overlapping
senders for the same reminder and verify the conflict blocks dispatch.
Drop a payment response, then confirm payment before the next reminder.
Expect no second charge, no stale reminder and an auditable outcome.

### BILL-03.1.2.2.1.2.3.1 — Reminder recipients and channels (locked)

Derive recipients from current billing permissions and the reminder purpose.
Prefer explicitly designated, verified billing contacts within their scope,
then eligible billing managers. Fall back to the verified billing account
owner only with independent authorization. Respect explicit recipient
restrictions. Workspace ownership alone grants no financial access. External
contacts may receive approved notices without membership or management rights.

Support reusable recipient, channel and escalation policies. Prefer verified
provider reminders where enabled. Keep the notification battery optional.
Use only explicitly bound, approved channels. Never enable paid channels
implicitly. Resolve current preferences, destination verification, permitted
content and delivery ownership at dispatch and retry. Keep operational
restriction notices free of private billing details.

Track each reminder occurrence by application, stage, billing account,
obligation, recipient and channel. Skip obsolete reminders after recovery.
Retry only failed deliveries and reconcile uncertain outcomes first. If
no authorized route exists, surface a redacted issue to authorized operators
and keep account recovery available.

Verify a successful email and failed push lead to a push-only retry.
Revoke the recipient before retry and verify no delivery. With no eligible
contact or manager, test both authorized and unauthorized owner fallback.
Verify an external invoice contact cannot change the subscription.

### BILL-03.1.2.2.1.2.3.2 — Retry exhaustion and outstanding debt (locked)

Reconcile uncertain outcomes before declaring retries exhausted. Stop
automatic attempts for that obligation until an authorized recovery
trigger. Preserve remaining paid coverage and applicable grace. By default,
suspend affected paid service when both end. Keep payment remediation
available and block unauthorized new exposure.

Allow declarative recovery stages, escalation and explicit cancellation
under agreed terms. Apply restrictions to the affected benefits. A failed
top-up grants no new funds. Preserve independently purchased credits,
customer records, outstanding obligations and financial history. Evaluate
credit use under the current agreement and independent access controls.

Track recovery, access, subscription and invoice states independently.
Cancellation never settles debt. Require separate authorization for
write-offs and forgiveness. Recompute eligibility on verified resolution.
See BILL-03.1.2.2.1.2.3.2.1 for future billing during suspension.
See BILL-03.1.2.2.1.2.3.2.2 for reactivation and the next step for adjustments.

Verify retries exhaust on day five of seven days of grace. Preserve access
through the agreed deadline, then suspend affected service. Verify the
unpaid invoice and a separate prepaid balance survive both suspension and
explicit cancellation. A late payment must not reactivate a canceled plan.

### BILL-03.1.2.2.1.2.3.2.1 — Future billing during suspension (locked)

Pause new recurring charges for affected services from the effective
suspension time by default. Support inline and reusable policies for
individual plans and components. Require explicit agreed terms for
continued contractual billing, ongoing resource charges or a reduced
retention price. Accrual alone never authorizes automatic collection.

Preserve existing invoices, independently purchased credits and fractional
balances. Settle eligible prior usage and bounded reservations under the
applicable historical terms. Use verified consumption time and policy
revision for late reports. Block new unauthorized usage. Infrastructure
costs alone cannot authorize charges. Suspension never implicitly deletes
data or changes provisioned resources.

Reconcile provider schedules with the effective policy. Surface incompatible
provider behavior and prevent duplicate charges when renewal races with
suspension. Explain each continuing charge and its authorization.

Verify a USD 99 January invoice survives suspension on January 9. With no
exception, February and March add zero. With an agreed USD 10 monthly
retention price for those two months, the balance is USD 119. Deliver
a pre-suspension usage event twice after suspension and bill it once.

### BILL-03.1.2.2.1.2.3.2.2 — Reactivation and outstanding obligations (locked)

Resolve applicable blocking obligations before reactivation by default.
Isolate unrelated debt. Support declarative exceptions for authorized
repayment arrangements and manual review. Derive the recovery path from
verified payment, current coverage, agreement status and security policy.
Expose a read-only explanation of outstanding amounts, applicable terms,
required actions and prospective charges before financial commitment.

Automatically restore eligible service when reconciliation confirms current
coverage and all other requirements hold. Paying an expired period settles
that debt only. Require an authorized renewal for new coverage and a new
agreement after cancellation. Preserve valid agreed pricing and require
acceptance of changed terms. Never silently bill skipped periods.

Recheck current permissions, suspensions and credential validity. Preserve
eligible credits, trial history and period usage. Prevent duplicate charges,
subscriptions and allowances across concurrent attempts and retries.

Verify payment during valid coverage restores eligible access once without
a new charge. Pay the same January obligation in April after coverage ends.
Verify no April access or charge until renewal is authorized. Race two
renewals and verify one subscription and one allowance grant. A security
suspension must still block access after payment.

### BILL-03.1.2.2.1.2.3.2.3 — Financial adjustments (locked)

Expose explicit operations for refunds, credits, corrections, forgiveness
and write-offs over a shared typed adjustment domain. Require a reason,
operation-specific authority and applicable SEC-04 approvals. Support
reusable policies. Never expose unrestricted balance mutation.

Link adjustments to their original records. Preserve historical prices,
quantities, revisions and protected audit evidence. Correct mistakes
through linked entries. Keep write-offs separate from forgiveness and
refunds separate from debt relief. Reevaluate access under current policy
without granting new authority.

Automatically validate scope, currency and remaining eligibility. Claim
the eligible amount atomically with a stable operation identity or reject
unsafe execution. Reconcile uncertain provider effects before retrying.
Coordinate external work durably and preserve the original outcome on
replay. See BILL-03.1.2.2.1.2.3.2.3.1 for adjustment policies.

Verify a USD 100 invoice with USD 60 paid and USD 20 forgiven leaves USD 20
outstanding. Race two USD 40 refunds against the USD 60 payment. At most
one may succeed. Replay it without a second refund. Verify a write-off
alone never records forgiveness or restores suspended access.

### BILL-03.1.2.2.1.2.3.2.3.1 — Adjustment authorization and limits (locked)

Default to inline adjustment policies. Extract the same object into a
reusable policy without changing behavior. The default syntax looks like this.

```ts
Billing.layer({
  adjustments: {
    refund: { min: usd(1), max: usd(500), approveAbove: usd(100) },
  },
})
```

Apply no arbitrary SDK amount limits. Require positive amounts in the
original currency. Combine applicable application, product, account,
actor and provider constraints with the remaining eligible balance.
Count pending and completed claims once. Enforce cumulative limits across
split requests. Reject excessive amounts without clipping or conversion.
Fail closed when required eligibility, policy or authority is unknown.

Allow an explicit full-remainder request to bypass the application partial
minimum by default unless disabled. Keep every other constraint in force.
Distinguish approval requirements from hard denials. Approval never raises
a hard ceiling. Bind sensitive approvals to immutable SEC-04 plans.
Expose a read-only explanation to authorized callers and revalidate before
execution. Preserve actor, reason, policy revision and financial evidence.

Verify inline and extracted policies agree. With USD 80 available, reject
USD 90 even with approval. With only USD 0.50 left under the example policy,
reject an ordinary partial refund below USD 1. Allow an explicit remainder
only if the provider and every other applicable rule permit it.

### BILL-03.1.2.2.1.2.3.2.3.1.1 — Adjustment ceilings and allowances (locked)

Use `min` and `max` for individual requests. Use `total` for an absolute
or percentage ceiling across adjustments against the original financial
record. Compute percentages exactly from its immutable eligible base.
Resolve additional scoped limits from verified context. An inline policy can reuse scoped limits.

```ts
const limits = { actor: { daily: usd(1_000) } }
const refund = { min: usd(1), max: usd(500), total: percent(50), limits }
```

Extract reusable declarations without sharing counters across operations
by default. Count pending and completed claims once in each applicable
scope. Atomically enforce all ceilings and reject unsafe execution.
Retain uncertain reservations until reconciled. Explain each applicable
constraint and the binding limit to authorized callers without mutation.

Verify a USD 800 payment with USD 200 refunded and USD 100 pending leaves
USD 100 under the 50% ceiling. With USD 920 already committed toward the
actor limit, only USD 80 remains available. Race two USD 50 requests and
verify only one succeeds. Splitting across actors cannot bypass the total.
See BILL-03.1.2.2.1.2.3.2.3.1.1.1 for windows. See the shared pool rules below.

### BILL-03.1.2.2.1.2.3.2.3.1.1.1 — Allowance windows (locked)

Default daily, weekly, monthly and yearly shorthand to calendar windows.
Support explicit rolling durations measured in elapsed time. Resolve
per-cycle windows from the applicable commercial agreement and reject
ambiguous cycle references. Enforce all applicable windows atomically.

Resolve calendar time zones in order from explicit policy, agreement,
verified allowance owner, application and finally UTC. Ignore client and
display preferences. Authorize and audit changes. Preserve established
windows and apply changes prospectively without granting a fresh allowance.

Evaluate boundaries using authoritative time at execution even if reset
jobs are delayed. Preserve window identity and policy revision. Count a
pending claim and its completion once per applicable limit, including
across boundaries. Explain the zone source, binding constraint and next
release to authorized callers.

Verify a USD 1,000 claim at 23:59 in Jakarta against a USD 1,000 daily
limit and a USD 1,500 rolling 24-hour limit. At 00:01 the next day, only
USD 500 is available. Change the device zone and retry with reset workers
paused. Expect the same result. Verify a calendar day crossing a daylight
saving transition can differ from 24 elapsed hours.

### BILL-03.1.2.2.1.2.3.2.3.1.1.2 — Shared allowances and rollover (locked)

Reuse `allowance()` policies across included benefits and financial
operations with independent counters by default. Bind consumers to an
explicit, scoped `pool()` to share capacity. Atomically enforce the pool
and each operation's own constraints. Never implicitly transfer capacity
between tenants, currencies or incompatible units.

Rollover is off by default. Support `rollover: true` and explicit caps and
expiration for eligible recurring grants and commercial pools. Never roll
over security or operational authority, credit ceilings or rolling limits.
Keep purchased balances and signed settlement remainders independent.

Preserve each grant's origin, policy revision and expiry. Exclude pending
claims from unused capacity. Settle or release against the original grant
under its original terms. Replenish and roll over once per period even
when workers retry or run late. Require authorized impact previews when
agents or operators change policies affecting existing grants.

Verify two operations using the same allowance definition have separate
counters. Bind both to a USD 1,000 monthly pool. With USD 750 consumed and
USD 100 reserved, carry USD 150 under an explicit USD 200 rollover cap.
Retry the transition and verify the pool opens with USD 1,150 exactly once.
See the pool ownership rules below.

### BILL-03.1.2.2.1.2.3.2.3.1.1.2.1 — Rollover caps and expiry (locked)

Keep rollover off unless enabled. With `rollover: true`, cap the combined
live rollover balance per counter or scoped pool at one regular grant.
The new regular grant sits outside the cap. Unused units carried forward
expire at the end of the next replenishment period. Never renew their age.
This bounds accumulation without repeating the allowance schedule.

Support inline rules and reusable policies. Inherit omitted settings from
the bounded default. Accept a fixed cap in the grant's unit and currency
or a percentage of the regular grant. Require explicit `'unlimited'` to
remove both cap and expiry. Purchased balances keep their own terms.

```ts
allowance(100, { rollover: true })
allowance(100, { rollover: { max: 50 } })
const premium = rollover({ max: percent(200), expires: '3 months' })
allowance(100, { rollover: premium })
allowance(100, { rollover: 'unlimited' })
```

Verify an annual plan granting 100 monthly with no use. At the third
monthly grant expect 200 by default when enabled, 150 with the fixed cap,
and 300 with premium. At month twelve expect 200, 150 and 300 respectively,
or 1,200 with explicit unlimited rollover. Disabled stays at 100.

### BILL-03.1.2.2.1.2.3.2.3.1.1.2.2 — Consumption order and grant allocation (locked)

Filter grants by verified scope, permitted use, expiry and available balance
before ranking them. To reduce wasted credits without configuration, spend
the earliest expiring eligible grant first. Non-expiring grants come last.
Break ties by oldest grant time, then stable grant ID. Support explicit FIFO
by grant time and ID. Support inline source priorities and reusable allocation
policies. Within each priority use earliest expiry unless overridden.

```ts
pool()
pool({ consume: 'oldest' })
const order = ['promotional', 'rollover', 'included', 'purchased'] as const
pool({ consume: order })
const customerFirst = allocation({ order, within: 'earliestExpiry' })
pool({ consume: customerFirst })
```

Authorized previews explain the split without reserving funds. At execution,
reserve all slices atomically and enforce applicable usage and security
limits regardless of funding source. Preserve grant IDs and amounts through
retries, settlement, refunds and corrections. Release failed reservations
under original grant terms. Require explicit authorization for overages.
Insufficient funds alone never authorize an external charge.

Verify a USD 45 request with USD 10 promotional expiring tomorrow, USD 20
rollover and USD 30 included expiring together later, and USD 100 purchased
without expiry. With rollover older than included, consume 10, 20 and 15
respectively and leave USD 115. Replay once and verify identical allocations
with no second debit. For a fresh text request against the initial balances
with an image-only promotion, consume 20 rollover and 25 included.

### BILL-03.1.2.2.1.2.3.2.3.1.1.2.3 — Plan changes and unused allowances (locked)

For recurring benefits, apply a verified immediate upgrade by granting
the increase multiplied by the fraction of the replenishment period left.
Default downgrades to the next replenishment. This preserves earned benefits
and avoids a full new grant for a last-minute upgrade. Keep price proration
explicit and separate. Capacity, permissions and security limits retain
their own rules.

Resolve individual allowance overrides before plan, application and SDK
defaults. Support inline rules and reusable policies.

```ts
const standard = transition({ upgrade: 'prorate', downgrade: 'nextPeriod' })
allowance(300, { onUpgrade: 'replace', onDowngrade: 'nextPeriod' })
```

Replacement applies the new full-period amount against recorded usage.
Deferral changes the allowance at the next replenishment. Preservation
keeps outstanding grants on original terms without an immediate new grant.
For immediate reductions retain usage and block excess consumption without
creating debt. Preserve purchased balances, reservation attribution and
existing rollover terms. Apply new rollover caps prospectively.

Preview the impact before changing grants. Apply verified changes once at
their effective time across all callers. Reconcile prior adjustments in
the period so retries and repeated switching cannot duplicate benefits.

Verify a halfway upgrade from 100 to 300 with 60 consumed. Add 100 to the
remaining 40. With 50 purchased and 20 rolled over, expect 210 total, or
310 under replacement. Replay the upgrade and expect no additional grant.
With 250 used, an immediate reduction to 100 leaves zero included units
available and creates no debt.

### BILL-03.1.2.2.1.2.3.2.3.1.1.2.4 — Pool identity and ownership (locked)

Default each allowance binding to a balance owned by the verified billing
account. Reusing a policy keeps counters separate. Explicitly bind operations
to the same stable pool identity to share capacity. Support independent
pools keyed by a verified scope such as a branch. Keep accounts isolated
even when they use identical declarations or local scope IDs.

Resolve the account, beneficiary, actor, credential and applicable scopes
from trusted Alchemy Domain context under BILL-01 and BILL-02. Reject
missing or ambiguous required bindings. Membership alone grants no spending
rights. Require explicit sponsorship for cross-workspace consumption.

Use `limit()` for a ceiling without reserving capacity. Use `budget()` to
reserve part of the parent balance for a child. Siblings cannot spend that
capacity without authorized redistribution. Reject over-allocation. Support
fixed amounts and verified model fields. Require authority for budget edits.

```ts
const credits = pool({
  allowance: 10_000,
  reserve: [budget(Branch, Branch.monthlyBudget)],
  limits: [limit(User, 500)],
})
```

Reserve against eligible grants and all applicable constraints atomically.
Debit the funded balance once and track consumption at each scope. This
lets teams share funds while guaranteeing explicitly reserved capacity.

Verify a 10,000 pool with 5,000, 3,000 and 2,000 reserved for three branches.
Spend 100 in the first branch. Expect 9,900 total, 4,900 in that branch
and 400 left for the user. Reject a sibling claim against that reservation.
Repeat with ceilings alone and verify no capacity is earmarked. Replay a
claim and verify no second debit.

### BILL-03.1.2.2.1.2.3.2.3.1.2 — Approval thresholds and separation of duties (locked)

Use `approveAbove` for one independent authorized reviewer. Supply no SDK
monetary threshold. Support a scoped role, progressive tiers and reusable
policies through SEC-04. Keep the same checks across all entry points.

```ts
const simple = { approveAbove: usd(100) }
const scoped = { approval: { above: usd(100), by: Supervisor } }
const financialApproval = approval([
  { above: usd(100), by: Supervisor },
  { above: usd(300), by: [Supervisor, Finance] },
])
const refund = { max: usd(500), approval: financialApproval }
```

Evaluate strict thresholds atomically against the proposed amount plus
pending and completed claims on the original record. Count each claim once
across actors and retries so splitting cannot bypass review. Apply the
highest crossed tier and retain all independent authorization requirements.
Approval cannot override a hard denial.

Require a distinct authorized person per required slot in the proper scope.
Exclude the requester and their delegates. Resolve credentials to underlying
identities. A second role or agent cannot supply another vote. Block when
reviewers are unavailable. Bind decisions to the immutable plan, revalidate
authority and expiry before execution and require fresh approval on material
changes. Deduplicate votes and audit outcomes. Authorized previews explain
the requirements without reserving funds.

Verify the example on separate eligible payments. USD 100 triggers no tier,
USD 150 requires a supervisor, USD 350 requires two distinct reviewers and
USD 501 is denied. Race two USD 60 requests on one payment. At most one
can proceed without tier approval. Replay and verify no duplicate claim.

### BILL-03.1.2.2.1.2.3.2.3.1.2.1 — Refund approval scope (locked)

Derive approval ownership from the verified operation. For refunds, resolve
the seller from the original payment's BILL-01 relationship automatically.
Use the recorded transaction scope and current refund approval permissions
so the same rule works across sellers without repeated organization mapping.

`approveAbove` requires no role or scope configuration. Support an explicit
reviewer role, owner or scope such as a branch or central workspace within
the authorized relationship. Validate overrides against trusted records.
No override grants authority or bypasses tenant isolation or SEC-04.

Never infer authority from owning the app or opening a workspace. Block
ambiguous ownership or missing reviewers without falling back to the
platform, developer or a parent organization. Explain the selected scope
and rule source in authorized previews.

Verify the same Finance rule on two payments. The CRM team's eligible
reviewers handle its subscription refund. The dealer's eligible reviewers
handle its customer's deposit refund. Switch the active workspace and
verify no reviewer gains access. Remove the dealer's last eligible reviewer
and verify that the request stays blocked without reaching the CRM team.

Decide customer policy overrides and inbox delivery separately.

### What the app declares

`ta add billing` previews an editable catalog, a subscription model, billing permissions, migrations, provider bindings and test fixtures. Reuse existing account and membership records. The app chooses who pays, who can manage billing and which actions consume capacity. Adding billing to an existing app requires an explicit mapping for existing customers and usage.

This proposed catalog uses an explicit USD helper. The starter supplies no prices.

```ts
// billing.ts
import { plan, usd } from '@ta-sdk/billing'

export const free = plan({ limits: { seats: 2 } })
export const pro = plan({
  monthly: usd('29.00'),
  limits: { seats: 10 },
  features: ['exports'],
})
```

Resolve stable plan keys to stage-specific products and prices on the server. Alchemy declares the catalog resources, webhook endpoint and secret bindings. A catalog edit must show its impact on existing subscriptions before any provider change. Keep provider IDs, credentials and raw receipts out of public model results.

Authorized agents must be able to create and update billing plans under
the same catalog rules as human operators. Resolve the actor, executor and
stage, preview subscription impact and apply SEC-04 approval requirements.
Return machine-readable outcomes. Verify a retried create produces one plan,
a stale edit fails without mutation and a permitted update preserves its
stable key. Decide the interface under BILL-03.4.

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

### PKG-01.5 — Independent notification channels (locked)

Ship email, SMS, push, WhatsApp and in-app delivery as independently
usable subpaths of `@ta-sdk/notifications`. The root composes channels.
First-party and third-party channels use the same extension contract.
This lets a team add channels without replacing its existing mail setup.

For example, send a password reset through `@ta-sdk/notifications/mail`
with an explicitly bound provider. Verify the app can build and send
through a test adapter without React, other channel SDKs, an inbox or
a preference store. Missing provider configuration must block delivery.
Installing the package alone enables no external sends.

For invoice reminders, evaluate current access and applicable preferences
at delivery. If email succeeds and push fails, retry only push. Reconcile
unknown outcomes before resending under SEC-07.3. Verify billing can run
without the notifications package. Provider paths and method names remain open.

## Admin is included by default

The default app template includes `@ta-sdk/admin` as a shared operator console. Headless apps can omit it. **Local Admin starts by default. Shared and production routes stay unmounted until the app explicitly enables them and configures operator access.** Local access requires an authenticated session on loopback. Workspace ownership alone never grants operator privileges.

**Automatic battery panels (locked).** Include Admin by default and allow
removal. When Admin is present, generate editable registrations for each
installed battery's panels in either installation order. For example,
adding Billing later registers its panels. Auth contributes users, sessions
and API keys. Tenancy contributes workspaces, memberships, invitations
and configured branches. Reuse the shared Users page. Installing either
battery alone leaves headless apps headless. Never create an operator,
grant access or enable deployed routes as a side effect.

Test both install orders and repeated generation. Expect one registration
per panel, preserved customizations and no runtime dependency on Admin
after removal. Apply SEC-06.5 to every panel operation.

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

### PKG-01.3 — Generator ownership (locked)

Each package supplies the generators for its own artifacts. The CLI owns
application scaffolding and runs generators contributed through the same
extension contract by first-party and third-party packages. This keeps
optional dependencies with their capabilities. Apps need neither a separate
`@ta-sdk/codegen` installation nor a hand-maintained generator registry.

The database package owns schemas, relationship types and migrations
(05.18.1–05.18.2). The typed client needs no generator. The HTTP
adapter owns OpenAPI generation and each battery owns its scaffolding.
Exact discovery APIs and additional command names remain open.

For example, run `ta dev` in a server-only database app without client
or HTTP packages. It refreshes required schemas automatically. Regenerate
twice from unchanged inputs and expect identical output with no client
artifacts. Schema generation alone must leave the database and finalized
migrations untouched. Only `ta migrate generate` finalizes a migration.
Verify that adding a third-party battery makes its generator available
without a CLI change and removing it leaves database commands working.

### PKG-01.8.1 — Application interoperability (locked)

Use `@ta-sdk/interop/cli` for generated application commands and
`@ta-sdk/interop/mcp` for MCP servers. Both derive schemas from explicitly
selected operation references (DECL-03.3). Select exposure separately for
each interface. Neither registration grants authority. Apply the same
server-side validation, permissions, approval and audit rules to both.

The SDK CLI (`ta`) runs the generator under PKG-01.3. The generated CLI
runs independently of an MCP server. Neither interface requires an AI
provider or agent runtime. Keep generator syntax and CLI helper names open.

The MCP helpers are named as follows:

```ts
const Tools = mcp('Crm', [
  expose(Contact, ['find', 'list', 'archive']),
])

Tools.stdio({ headers: { token } })
```

`expose` comes from `@ta-sdk/db` and returns `ExposedOperation` values, a contract
in `@ta-sdk/core` that any package can supply. Each tool is named after its grant. The
`first`, `count` and `exists` tools share the grant of `list`.
The server's owner supplies the headers, never the client. `Tools.layer` registers
the tools on a native Effect `McpServer`. MCP over HTTP is not built yet.

For example, expose customer search on both interfaces and leave archive
private. Verify an agent can discover the command with `acme customers
search --help`, inspect inputs and receive structured results or errors
with meaningful exit codes. Run the same search via MCP without installing
the app CLI. Confirm neither interface exposes archive, both deny access
after revocation and the noninteractive CLI respects SEC-06.3.3.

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
