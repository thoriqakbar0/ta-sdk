# Background work and live data

[Planning index](README.md) · [CRM](crm.md) · [Verification](verification.md)

**Proposed runtime contracts.** A sales team imports 10,000 contacts, watches progress across tabs, then automatically follows up with qualified leads. The import must survive a restart. A revoked viewer must stop receiving updates. Retrying a delivery must not send the same email twice.

## Battery boundaries

The [battery lifecycle](batteries.md#cli-lifecycle) generates editable job and workflow code where needed. Keep queue bindings and host selection in the app's Alchemy stack. Pass an explicit user or service identity for personal apps. For shared work, use the app's membership authority and enforce its generated rules again when the job runs. Before removing or updating a battery, inspect pending messages and sleeping runs for references to its handlers.

## Choose the smallest mechanism that fits

| Need | Starting point | CRM example |
| --- | --- | --- |
| Synchronous decision | Transaction or Alchemy aggregate | Enforce the last available contact slot |
| Reaction to a committed fact | [Domain policy](https://alchemy.run/domain/policy/) | Index a created contact |
| Buffered work with independent retries | [Queue](https://alchemy.run/cloudflare/messaging/queues/) | Process chunks of CSV rows |
| One future action | Scheduled command or delayed delivery | Remind an owner tomorrow |
| Recurring work | [Cron trigger](https://alchemy.run/cloudflare/messaging/cron/) | Start monthly reports |
| Multiple steps with waits and recovery | [Checkpointed workflow](https://alchemy.run/cloudflare/compute/workflows/) | Pause onboarding for two days |
| A process spanning business decisions | [Domain saga](https://alchemy.run/domain/saga/) | Reserve capacity, provision a plan and compensate on failure |
| Keyed state that outlives a request | [Alchemy Domain host on Rivet](https://alchemy.run/domain/rivet/) or [Cloudflare](https://alchemy.run/domain/cloudflare/) | Coordinate one workspace or long-lived assistant |
| Current state or ordered history | [Domain view](https://alchemy.run/domain/view/) or [stream](https://alchemy.run/domain/stream/) | Show import progress or an activity feed |

Keep Alchemy's native types, scheduling and hosting available. The snippets below explore thin syntax over those mechanisms.

## One job, one trigger

```ts
export const importChunk = job({
  queue: importQueue,
  input: ImportChunk,
  retries: 3,
  run: ({ workspace }, chunk) => importRows(workspace, chunk),
})

export const indexContact = job({
  on: Contact.created,
  run: ({ search }, event) => search.upsert(event.contact),
})

export const monthlyReport = job({
  cron: '0 0 1 * *',
  run: () => enqueueWorkspaceReports(),
})
```

Use separate handlers for notifications, search and analytics so one failure can be retried independently. Bind the queue and consumer explicitly in the Alchemy stack. Validate that exactly one trigger was selected. Explore `send`, `batch` and `sendAt` only when the chosen backend supports their semantics.

### Delivery contract

1. Validate the upload, store the private file and record the import under the authorized workspace. Pass a file reference and row range to each delivery.
2. Record committed work and its dispatch intent together. Use a Domain event or a transactional outbox for SQL. Recover an intent left pending after a crash.
3. Carry the tenant, operation ID, initiating actor or service identity, payload version and trace ID. Recheck applicable permissions when execution starts. A client-supplied workspace ID alone proves nothing.
4. Expect at-least-once delivery. Use a stable key per tenant, import and row. Commit each row and its recorded outcome atomically. A retry must distinguish a previously committed row from a genuinely conflicting contact.
5. Bound batch size, concurrency and per-tenant throughput. Retry transient errors with backoff. Record permanent row errors separately. Send exhausted deliveries to a dead-letter queue or equivalent failure store with an audited retry action.
6. Retain the same delivery identity after a lost acknowledgement. For external effects, pass a provider idempotency key or reconcile the provider's receipt. If neither is available, expose an uncertain outcome and define human recovery.

A scheduled job needs a time zone, overlap policy and missed-run policy. Give each scheduled occurrence a stable identity. Decide how manual retries interact with the next occurrence.

## Durable workflows

```ts
export const onboarding = workflow({
  input: CustomerRef,
  async run({ step, sleep }, customer) {
    await step('welcome', () => sendWelcome(customer))
    await sleep('2 days')
    const active = await step('check-activity', () => isActive(customer))
    if (!active) await step('reminder', () => remindIfEligible(customer))
    await sleep('5 days')
    await step('follow-up', () => followUpIfEligible(customer))
  },
})
```

Test start, status, signal, cancellation, timeout, retry and resume through a stable run ID. Keep step identities and outputs durable. Version long-lived definitions so an in-flight run can finish after a deployment. Recheck consent, current ownership and subscription state inside the step that sends. Checkpointing does not make third-party calls exactly once.

For multi-domain work, specify compensations for completed steps. Releasing a reservation can be retried. An email already delivered cannot be undone. Record which step failed, what was compensated and what needs intervention.

## Live sync

The simplest client should be `useLive(Contact.list)` when the operation has an explicit live source. A plain Drizzle query stays a snapshot until a change and invalidation strategy exists.

- **View** — Read the latest state and subscribe to updates for a given key. Carry a version or position so a client can detect gaps and wait for a committed change to appear.
- **Stream** — Read an ordered event history from a cursor. Deduplicate on reconnect. If the cursor has expired, refresh from a consistent snapshot.
- **SQL** — First test invalidation and refetch after a committed write. Include imports, jobs and external writers in the change source. If that coverage is incomplete, label the read as a snapshot.
- **Optimistic UI** — Tie each pending update to a command ID. Reconcile or roll it back on denial, conflict or failure. Test stable ordering, filters and page boundaries while rows change.
- **Isolation** — Key caches by actor, tenant, operation and arguments. Authorize the initial read and subsequent emissions. Explicitly invalidate subscriptions on membership changes, even during an idle feed. On switch or sign-out, discard old data and ignore late frames.
- **Presence** — Track connections with expiry separately from durable business state. A disconnected tab must not leave a permanent online indicator.

## Actors and operations

Use a durable identity for state that needs coordination, such as one workspace, document room or persistent support agent. A key locates state. Access still depends on a verified actor and target. Use native Alchemy clients and host Layers first. Avoid allocating one actor per ordinary SQL row without a concrete concurrency or lifecycle need.

Trace each action through its domain event, queue attempts, workflow steps, provider calls and final outcome. Record queue age, retry count, failed deliveries, workflow duration and sync lag. Keep audit entries for privilege changes and manual replay. Redact credentials and customer payloads. Define retention and deletion for event history, files, derived search indexes and exported data.
