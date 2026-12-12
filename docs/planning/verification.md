# How to choose the API and prove the app works

[Planning index](README.md) · [CRM](crm.md) · [Runtime](runtime.md)

The objective is a correct build followed by a correct change on populated data. Count a short implementation as a win only when it meets the same behavioral and typing requirements.

## Evidence already available

- [Native scenarios](../../benchmarks/FINDINGS.md) cover CRM, booking, organizations, subscriptions, metered AI and jobs. Three builders initially struggled to run the Worker independently. The shared sandbox removed repeated setup.
- [CRM comparison](../../experiments/dx-01/README.md) covers independent builds, edits and replay. A visible Add button was ambiguous when a viewer also owned a private list. Verify the destination of each write.
- [Effect comparison](../../experiments/dx-02/README.md) found that every builder bypassed some type information and none used the optional tenant helper. Test whether a scoped default prevents these mistakes. These studies concern one application and do not establish a universal fastest API.

### Commands available today

Run from the repository root with Node 26, locked dependencies and Chromium for browser cases. See [testing](../../TESTING.md) for setup.

```sh
npm run typecheck
npm run test:inbox
npm run test:effect
npm run test:harness
npm run -s bench -- inspect --app jobs --json
npm run -s bench -- verify --app jobs --json
npm test
```

The named benchmark selects a native fixture. The inbox and Effect examples have separate runners. None of these commands implements the proposed CRM or proves cloud deployment.

## Proposed agent workflow

The [current CLI](../../README.md#use-the-cli) covers flag management, app and scenario generation, local development, checks, tests and native benchmark inspection and verification. The table describes the wider [CLI contract](cli.md). Today `dst:run` controls only explicitly injected time and randomness.

| Command family | Observable result |
| --- | --- |
| `ta add`, `ta inspect`, `ta update`, `ta remove` | Resolve scoped packages, report dependencies and local edits, preview diffs and preserve data. Run the [battery acceptance cases](batteries.md#acceptance-criteria) |
| `ta make:*` | Editable model, page, job, mail or test files. For example, `ta make:model Contact` creates `models/contact.ts`. Show conflicts before changing existing code |
| `ta dev`, `ta seed`, `ta reset` | Isolated local app, deterministic users and disposable fixture data. Identify the target before any reset |
| `ta inspect --json` | Source locations, owners, scopes, public operations, resource bindings, event consumers and associated tests |
| `ta check` | Strict TypeScript, missing services, duplicate owners or commands, invalid references, migration drift and client/server boundary errors |
| `ta test`, `ta dst:run` | Stories, provider fixtures, queue draining, controlled clock, cancellation and fault injection |
| `ta db:compat`, `ta db:plan`, `ta db:migrate`, `ta db:verify` | Report [adapter risks](database.md), review the plan, rehearse transfer and reconcile separately from normal verification |
| `ta logs`, `ta trace` | Correlate one request with domain decisions, provider calls and asynchronous work |
| `ta verify --json` | JSON results and a Markdown report with reproduction commands |
| `ta bench`, `ta bench:compare` | Run [throughput tests](benchmarks.md) separately from verification. Write a [Markdown report](benchmark-report.md) and JSON summary |
| Preview and deployment | Call Alchemy explicitly with the selected stage and reviewable plan. Keep local verification independent of cloud credentials |

Return a result per check with status, source fingerprint, command, environment, fixture or provider mode, observed outcome and evidence path. Distinguish passed, failed, skipped and missing coverage. A graph can help someone navigate dependencies. TypeScript remains the source of truth and JSON is the automation interface.

## Customer lifecycle scenario

Use two independent browser sessions, two workspaces, an editor and a viewer. Keep the database between the build and change. Capture provider calls locally.

| Phase | Action | What must be visible in the evidence |
| --- | --- | --- |
| Sign up | Create a workspace and invite a teammate | Accept once, reject another recipient, preserve membership on reload |
| Authorize | Try the same operation as editor and viewer using real cookies and Origin | Authorized write succeeds. Denial leaves both tenants, the queue and the inbox unchanged |
| Isolate | Use the same contact email in both tenants, then forge a cross-tenant reference | Both valid rows survive. Reads, updates, deletes, joins and search remain scoped |
| Upgrade | Cancel checkout, then send a verified activation twice | Only the verified tenant gains Pro. Duplicate and stale events do not restore revoked access |
| Import | Load 1,000 contacts, interrupt a worker and repeat a chunk | Exact counts, stable delivery keys, recorded row failures and no duplicate charges |
| Race | Run two creates against one remaining slot | One succeeds, one gets the typed limit error and exactly one follow-up is queued |
| Sync | Open two tabs, disconnect one, change a record and reconnect | Both converge. Revocation and workspace switching stop old updates |
| Automate | Advance a test clock by two days, restart and advance five more | No repeated welcome. Skip reminders for active, unsubscribed or ineligible recipients |
| Renew | Advance to the billing boundary and deliver a simulated invoice event | Reconcile invoice, metered usage and current entitlement once. Time alone cannot confirm payment |
| Downgrade | Cancel at period end with work pending | Preserve prior records, restrict new over-limit writes and recheck queued paid features |
| Change | Apply an additive migration and new authorization rule | Seeded data, active sessions, pending invites and old workflow runs remain usable |

Run invariants and stories in memory, real adapter tests against local providers, browser and direct HTTP checks against the Worker, and offline Alchemy graph inspection. Report sandbox or live-provider checks separately. Validate the tests themselves by introducing known defects in disposable copies, such as an omitted tenant predicate or a misbound queue consumer.

## Factories and fakes

The proposed `@ta-sdk/testing` fixture supplies factories, assertions, a clock and isolated provider replacements per test. Keep factory methods out of production model exports. Derive required fields from the schema and let the app define meaningful states. Generate deterministic IDs and values from a seed and a per-test sequence.

```ts
test('a viewer can see a contact but cannot delete it', async ({
  Workspace, User, Contact, actingAs, assertExists, Queue,
}) => {
  const team = await Workspace.factory().create()
  const viewer = await User.factory().for(team).viewer().create()
  const contact = await Contact.factory().for(team).create()
  const client = actingAs(viewer).in(team)

  Queue.fake()
  await client.call(Contact.list).assertContains({ id: contact.id })
  await client.call(Contact.remove, { id: contact.id }).assertForbidden()
  await assertExists(Contact, { workspaceId: team.id, id: contact.id })
  Queue.assertNothingPushed()
})
```

Run the authorized owner control against the same operation on a separate fixture. Verify a missing mapping fails closed. Exercise the deployed request shape through a direct HTTP test too. Factory setup may insert fixtures directly, but `actingAs` must invoke the same authorization and validation as the application.

```ts
test('welcome work is queued and delivered once', async ({
  Mail, Queue, registerCustomer, SyncCustomer, WelcomeEmail,
}) => {
  Mail.fake()
  Queue.fake()
  const customer = await registerCustomer()
  Queue.assertPushed(SyncCustomer, { userId: customer.id })
  await Queue.drain()
  Mail.assertSent(WelcomeEmail, { to: customer.email, times: 1 })
})
```

The example app's `SyncCustomer` job sends the welcome email. A queue fake records accepted deliveries until drained. A mail fake records the resolved recipient and template without contacting a provider. Bound draining by time and attempt count. Report pending work on failure. Inject fakes via per-test services and release them after the test. Run two fixtures concurrently to prove their recordings cannot leak. Check duplicate delivery and partial notification failure separately with adapter tests.

### Seed scenarios

```sh
ta seed
ta seed --scenario enterprise --seed 42
ta seed --scenario expired-subscription --seed 42
```

The default seeder provides a personal user and adds workspace fixtures only with tenancy. Named scenarios are editable app registrations. For example, the enterprise fixture can call `await Contact.factory().for(team).count(100).create()`. The expired subscription fixture supplies a past entitlement boundary and a recorded provider event. Fail on missing dependencies or unknown scenarios.

Use synthetic data in disposable local targets. Record the scenario, seed, fixture version and clock for replay. An identical rerun reconciles only seed-owned rows without duplicates. Stop on conflicts with unrelated rows. Run outbound integrations against fakes. Never infer production access from a fixture role.

## Convention acceptance checks

Run each [audit case](conventions.md#iterations-to-test) with the default and one local override. Check actual behavior through the public entry point. Count author decisions, duplicated declarations, changed files and edits to generated wiring separately. A smaller handwritten diff that moves hidden work into a generator still needs an inspectable plan.

| Change | Evidence required |
| --- | --- |
| Start personal, then add tenancy | Existing personal records stay private. Missing actor, forged owner, revoked member and cross-tenant references are denied in UI, HTTP and jobs |
| Add a field or replace an action | Adding an internal note does not expand public input, output or Admin. Seed a private value and verify it is absent from client types, forms, nested responses and CLI output. Reject forged ownership, writes to private or read-only fields and attempts to widen access through `input` or `select`. Replacing create preserves quota enforcement and typed failures |
| Remove Admin or replace UI | A headless build imports no panels. A second client gets the same permitted data. Both drop rows on workspace switch |
| Change a flag or payment adapter | A preview produces no exposure. An unauthorized edit produces no revision. Duplicate provider events produce one entitlement change |
| Interrupt a job or workflow | A retry preserves its delivery ID. A sleeping workflow resumes under its old version and rechecks current consent |
| Change the database | Run identical contracts against local D1 and a real disposable PostgreSQL instance. Rehearse copy interruption, stale-plan rejection, failed verification, rollback before target writes and reconciliation after writes. Check source integrity after each failure |
| Override the deployment stage | Local verification needs no cloud secrets. A missing binding fails visibly. No remote mutation occurs during preview |

A missing adapter is an explicit coverage gap. Keep the deployed host, SQL dialect and driver visible in every result. Proving an operation against one SQLite fixture cannot establish PostgreSQL behavior.

## Next experiment

Compare three implementations of the same brief.

1. Native Alchemy Domain and Drizzle with explicit wiring.
2. Portable `model` with explicit `query` and `action` handlers using the same grants and field selections.
3. Scoped `model` shorthand and generated wiring with the same public types. Replace one shorthand operation in the change phase.

Keep time budgets, tool access, starter resources, provider fixtures, evaluation rules and documentation coverage comparable. Use fresh builders when authorized. Keep the frozen experiments intact and use a new output directory per trial. Record whether builders received the app-building skill.

Start each trial with the same ownership and identity requirements. Record any generated files and package operations. First ask for contact creation and live listing. Then ask to let editors delete contacts unless an active deal references one. Finally add a resumable import while preserving the original contacts. Test the front end, direct API and stored state independently. Repeat the trial on a booking or metered usage problem before generalizing.

Rank correctness and isolation first, then type safety and upgrade survival. Report build and change time, token use when available, files read and edited, manual fixes, failed attempts and reproducibility. Keep failed trials in the denominator. Publish raw results and scoring rules alongside any chart. Reject syntax that saves lines by concealing an untested authorization or consistency requirement.

## Open questions for the next design session

- **Where does a live read come from?** Compare a Domain view against committed SQL invalidation using the same two-tab test. Measure stale time, reconnect behavior and tenant revocation.
- **Which code reaches the browser?** Compare a generated client with direct server-module imports. Inspect the bundle for secrets, provider dependencies and private commands.
- **Who owns the last slot?** Compare a single database transaction with a workspace reservation aggregate under concurrent manual writes and imports. Include abandoned reservations.
- **What survives a version change?** Replay an old event history, pending queue message and sleeping workflow against the new app. Specify which handler owns each version.
