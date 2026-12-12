# Portable records with @ta-sdk/db

[Conventions](conventions.md) · [CRM](crm.md) · [CLI](cli.md) · [Verification](verification.md)

**Target design.** The default app includes `@ta-sdk/db`. Core, pure Alchemy Domain models and external-service operations work without SQL. The [current Worker](../../examples/effect-contacts/worker.ts) declares SQLite tables directly and [its stack](../../examples/effect-contacts/alchemy.run.ts) binds D1. This proposal starts with that host and uses PostgreSQL as the first independent portability test. Neither the package nor the migration commands ship today.

## Smallest personal model

```ts
// models/todo.ts
import { model, text, boolean } from '@ta-sdk/db'

const Todo = model('todo', {
  fields: { title: text(), completed: boolean().default(false) },
  fillable: ['title'],
  visible: ['id', 'title', 'completed'],
})

export const list = Todo.list()
export const create = Todo.create()
```

Declare `fillable` once for fields that clients can supply to standard writes. Use `visible` for fields that can appear in responses. Both default to empty. An operation can narrow either list with `input` or `select`. Reject attempts to widen them. Server-managed ownership, IDs and timestamps cannot be fillable.

The generator writes the stable key once. A filename change cannot rename stored data. Omitted scope means authenticated personal ownership. A missing actor fails closed. A client can create a title and read its own rows. It cannot set ownership, completion or timestamps. This example deliberately offers no update or delete. Only entries in the app's public API allowlist reach a client.

For a shared model, specify workspace scope and a named grant per operation through a policy or inline rule as in the [CRM](crm.md#one-contact-model). Global scope always requires explicit rules. Adding tenancy never changes an existing model's scope. An authorized service acts under an explicit policy.

## Validation and relationships

Declare field constraints once. For example, `text().min(2).max(100)` supplies form hints and server validation. Reject invalid direct requests with stable field errors before persistence. Enforce scoped uniqueness in storage, including concurrent writes. Map a duplicate to the same typed error on either dialect. Never send the browser private validators, data or credentials.

A richer version of the [CRM](crm.md#one-contact-model) can replace the free-text company field with a relationship after a reviewed backfill. The following fragment assumes registered model references.

```ts
const fields = {
  name: text().min(2).max(100),
  email: email().unique(),
  company: belongsTo(Company),
}

const relations = {
  deals: hasMany(Deal),
  tags: belongsToMany(Tag),
}
```

- `belongsTo` proposes a scoped foreign key. `hasMany` uses the inverse key. `belongsToMany` proposes a join table with unique scoped pairs. Require an explicit key when two paths match. Default to restricting deletion. Review cascades separately.
- Require matching workspace keys on both sides, including the join table. Verify access on related rows and bound nested result sizes. Select returned relation fields explicitly. A parent permission cannot grant access to a child.
- Load requested relations in bounded batches. Reading a property never runs SQL. Reject unknown paths and cycles before execution. Verify query counts with one parent and a full page.

### Experimental fluent queries

Compare this shorthand against a native Drizzle implementation before committing to a second query builder. These are server-side fragments for a model that also declares a status field and the relations above.

```ts
const scopes = {
  active: q => q.where('status', 'active'),
  recent: q => q.orderBy('createdAt', 'desc'),
}

const page = Contact.active().recent().with('company', 'deals').paginate(20)
```

Register `scopes` in the model declaration. A scope can only refine an authorized query. Preserve field and relation types, reject invalid values and cap page size. Use opaque cursors bound to the actor, workspace, filters and stable order. Keep scopes and query builders server-side. The UI still calls `useQuery(Contact.list)`.

Compare tenant isolation, returned rows, SQL round trips, cursor stability and edit effort against the same Drizzle query. Keep the native path if the shorthand adds hidden queries, loses type information or makes the change harder.

## What the package owns

| Declared once | Derived behavior |
| --- | --- |
| Stable model key such as `salesLead` | Singular physical name `sales_lead`, scoped primary and relation keys, opaque application-generated string ID and server-maintained `createdAt` and `updatedAt` |
| Fields | Required by default. Generate Effect-compatible validation, output types, Drizzle schema and dialect-specific migration proposals from the same declaration |
| Operation | Derive input validation and response types from the effective field lists. Reject unknown input. Scope reads, joins, writes and uniqueness automatically. Keep internal fields out of results, forms and logs |
| Public contract | Preserve typed successes, failures and required Effect services. Return stable errors for denied access, uniqueness conflicts and exceeded quotas. Keep provider diagnostics server-side |
| Store binding | Resolve the app's single default store from Alchemy through an Effect Layer. Multiple stores require an explicit owner for each model. Never choose the first available connection |

Keep defaults visible in `ta inspect`. Reject collisions after name normalization. A rename needs an explicit mapping. Preserve existing physical names and keys when adopting a database. For example, the current Worker uses workspace plus email as a contact key. Introducing an ID there requires a reviewed backfill and relation mapping.

## Portability boundary

- Start with text, booleans, signed 32-bit integers, opaque string IDs and UTC instants at millisecond precision. Keep omission, an explicit null and a default distinct. Reject lossy conversions. Store monetary amounts in checked minor units with currency and a declared range.
- Normalize comparison keys in application code under a versioned rule. Enforce tenant uniqueness on those keys. Use deterministic ordering with an ID tie-breaker for pagination. Test case, Unicode, null order, precision and cursor behavior on each adapter.
- Require proof for composite foreign keys, atomic quota checks, conditional writes, deduplication and committed change delivery. Reject an unsupported operation before deployment. A sequential read and write cannot replace a required atomic decision.
- Drizzle remains the SQL implementation. Allow native tables, SQL, extensions, indexes and explicit transactions at the server boundary. Record the owning module, required dialect and behavioral test. Preserve authorization and scope. Unknown dynamic SQL or external writers require review. A successful type check alone cannot certify portability.
- A Domain aggregate, external service or queue retains its own state and delivery semantics. Classify projections as rebuildable only with a tested source and replay cursor. Keep one authoritative writer for each fact.

## Moving a populated app

For normal schema changes use `ta migrate:status` and `ta migrate` on the configured store. Keep reviewed SQL in `migrations/<dialect>/` for new starters. Preserve applied history per store. Generate a target baseline from the logical schema when switching dialects. Never run SQLite history as PostgreSQL SQL.

```sh
ta db:compat postgres --json
ta db:plan postgres
ta db:migrate postgres --dry-run
ta db:migrate postgres
ta db:verify postgres
```

These proposed commands default to isolated local resources. An unconfigured destination blocks copying. For remote work require an explicit stage, named source and destination bindings, authorization and approval of the exact plan. Use a fresh target. Keep the source intact.

1. **Inventory.** Classify each model, operation, battery, migration and native dependency as supported, blocked or needing review. Include Better Auth, memberships, provider receipts, flags, audit, analytics, outbox and idempotency records. Identify external systems that stay in place. Report source locations and missing evidence.
2. **Plan.** Record source and target fingerprints, schema and key mappings, constraints, conversions, downtime, writer controls, backup restore proof and rollback limits. Unresolved reviews, changed fingerprints or a missing capability block application. Dry runs perform no mutations.
3. **Copy.** Start with a maintenance window. Fence all writers including workers, imports, webhooks and scheduled jobs. Buffer or safely reject arrivals. Copy a consistent snapshot in resumable, idempotent chunks. Preserve IDs, revisions, cursor positions and relationships. Copying never emits product events.
4. **Verify.** Compare per-tenant counts and canonical row digests, constraints and relationships. Rehearse login and revocation, denied actions, the last-slot race, duplicates, quiet tenants, pending deliveries and reconnects on isolated fixtures. Ensure probes leave no customer changes. Counts alone cannot pass.
5. **Cut over separately.** Keep writes fenced through final reconciliation. Preview and deploy the reviewed Alchemy binding change explicitly. Invalidate caches, reconnect subscriptions, check reads, then resume a single writer and drain buffered deliveries. Before target writes, roll back by restoring the source binding. After target writes, fence again and reconcile the delta or use a tested reverse transfer. Never blindly switch back.

Write a redacted Markdown report and JSON summary for each attempt, including interruptions, discrepancies and rerun instructions. Neither verification nor deployment authorizes deleting the old database.
