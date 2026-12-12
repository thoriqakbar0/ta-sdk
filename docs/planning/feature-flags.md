# Feature flags as the first SaaS battery

[Planning index](README.md) · [Working example and CLI](../../examples/flags/README.md) · [Shared Admin specification](admin.md)

## Current baseline

The [evaluator](../../src/flags.ts) validates a JSON rule snapshot with Effect Schema. TypeScript infers flag names. [CLI edits](../../bin/flags.mjs) change the file. Running consumers need a reload or rebuild. The signed-in Worker example sends decisions to the browser. [Seeded simulation](../../examples/flags/rollout.ts) checks expansion over a manual clock. There is no deployed management service, analytics collector or Admin screen today.

Keep these behaviors through future changes.

- Disabled wins over overrides. Missing scoped identity fails closed. Exclusion and inclusion precede the rollout bucket. Reject contradictory rules.
- A workspace rollout assigns teammates together. User targeting follows the user across workspaces. Obtain IDs from authenticated server context after checking membership.
- Keep the versioned hash stable across SDK, CLI and dashboard. In the current example, workspace `design` lands in bucket 49 for `new-inbox`.
- Keep permissions, paid entitlements and release decisions separate. A flag cannot grant a paid feature or bypass a server permission.

## Proposed authoring experience

The planned `ta add flags` installs `@ta-sdk/flags`, generates an editable `flags.ts` and registers the panel if Admin is present. Follow the [battery lifecycle](batteries.md#cli-lifecycle). The existing file-backed evaluator remains at `ta-sdk/flags`. Add tests and simulations next to existing app code.

```text
flags.ts
admin.ts
alchemy.run.ts
app/dashboard/page.tsx
tests/flags.test.ts
simulations/rollout.ts
```

```ts
// flags.ts — proposed API
import { flag } from '@ta-sdk/flags'

export const newInbox = flag('new-inbox', { scope: 'workspace', rollout: 10 })
export const darkMode = flag('dark-mode', { scope: 'user', default: true })
export const maintenance = flag('maintenance', { scope: 'global', default: false })
```

Generate a disabled flag from one stable key and an explicit scope unless the author requests `--enabled`. The same declaration supplies the typed reference, CLI target, local test and optional Admin entry. A rollout percentage takes effect only after enablement. The flag name is a stable identifier. Code owns the scope, fallback, optional custom eligibility rule and type. Runtime state owns the stage-specific switch, current percentage, overrides, revision and change history. Code defaults initialize a new stage. Redeploying code must preserve operator changes. A custom resolver must be deterministic over explicit inputs if the inspector is to reproduce its decision.

For existing apps, import the JSON rules once into the selected store and compare decisions before switching reads. Avoid two writable sources for a single stage. Global flags and runtime resolvers are proposals. Decide the exact precedence of defaults, eligibility, overrides and rollout before adding them.

## Four interfaces for the same flag

| Surface | Candidate calls | Contract |
| --- | --- | --- |
| Server | `await newInbox.enabled(team)`, `await newInbox.explain(team)`, `await flags.for(team)` | Return one decision, the reason or a scoped snapshot. Bulk reads must use the correct identity for every scope. |
| React | `useQuery(newInbox.decision)`, `<Feature flag={newInbox} fallback={...}>` | Ship only a public reference and authorized decision. Handle loading, reconnection, sign-out and tenant switching. |
| Operator | `enable()`, `disable()`, `enableFor(team)`, `disableFor(team)`, `reset(team)`, `rollout(25)` | Restrict mutations to an authorized management client. Reset removes the override. |
| CLI and Admin | Inspect, explain, simulate, preview, change, schedule, audit and roll back | Both invoke the same operations. Require an explicit target stage for remote writes. |

Keep the existing `flag:check` as the CLI explanation path. Compare any new spelling against the cost of supporting two names. Proposed additions include `flag:history`, `flag:rollback`, `flag:analytics` and remote `--stage` support. Today the CLI operates on local files.

## User analytics

On a user's detail page, select a workspace, flag and time window. Show the current decision, reason, rule revision and bucket where applicable. Separately show last observed exposure and use. A current decision cannot establish what somebody saw yesterday.

| Signal | When to record | What it answers |
| --- | --- | --- |
| Evaluation | The app evaluates a flag during a real request | Which decision did the server return? |
| Exposure | A person actually encounters the selected experience | Who saw the new experience? |
| Usage | A named product action succeeds, such as sending from the new inbox | Who used it after seeing it? |
| Management change | An authorized operator commits a revision | Which change could explain a difference? |

Use an event ID for deduplication. Record time, stage, flag key, revision, decision and the minimum permitted user and workspace identifiers. Keep operator audit events separate from product telemetry. Never count CLI checks, dashboard previews, tests or simulations as product traffic.

Report configured rollout separately from observed reach. For an adoption metric, divide distinct exposed users who subsequently used the feature by distinct exposed users in the same stage, workspace, revision and time window. Show no data when the denominator is empty. For a workspace rollout, also report distinct workspaces so one large team cannot distort reach. Define retention, deletion, redaction and who can inspect individual activity before collecting events.

## Storage and execution

Keep the pure evaluator independent from the management store. Start with memory for isolated tests and file snapshots for local development. For SQL management, reuse the configured [database adapter](database.md) for revisions and audit history. Commit them atomically. Verify identical decisions, stable subject IDs, overrides, rollout buckets and revision order before switching stores. Consider KV for distribution with explicit freshness limits, Durable Objects for serialized updates or a custom Effect Layer for an existing provider. Declare resources and bindings through Alchemy. Avoid adding multiple stores until a measured workload requires them.

Keep the evaluator usable without tenancy, Admin, analytics or React. Workspace decisions require a trusted workspace identity. Integrate with `@ta-sdk/tenancy` when it is installed. Split evaluation, targeting, storage drivers, management commands, UI and simulations when their dependencies diverge. Browser bundles must exclude targeting lists, server resolvers and write credentials.

## Acceptance checks

- Run the same target through SDK, CLI and Admin. Compare result, reason, bucket and revision.
- Simulate 10,000 workspaces with a fixed seed at 10%, 50% and 100%. Verify cohort stability, exclusions, teammate agreement and the emergency off switch.
- Test an operator editing a stale revision, unauthorized mutation, rollback and cross-stage isolation.
- Verify that a live client drops prior decisions after a workspace switch or revocation. Test cache expiry and a management-store outage.
- Replay an exposure twice and count it once. Evaluate without displaying anything and count zero exposures. Verify that support staff cannot inspect another tenant without an appropriate grant.
