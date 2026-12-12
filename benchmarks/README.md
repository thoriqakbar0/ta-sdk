# SaaS benchmark harness

Can an agent make a change through the normal UI and prove the same rules hold when a client calls the server directly?

## Run from the repository root

Use Node.js 26. On Linux without the Chromium system dependencies, Playwright also provides `npx playwright install --with-deps chromium`.

```sh
npm ci
npx playwright install chromium
npm run -s bench -- inspect --json
npm run bench -- verify --app organizations
npm test
```

The lockfile pins Effect 4.2.1 to match the Alchemy beta. During a clean install, npm warned that some transitive `@distilled.cloud` packages request Effect 4.1.x. The local checks ran with the pinned versions. Cloud deployment compatibility remains unverified.

| Brief | Scenarios | What could go wrong |
| --- | ---: | --- |
| [CRM](specs/crm.md) | 3 | An owner filter goes missing on update. Email uniqueness accidentally applies to every seller. |
| [Booking](specs/booking.md) | 3 | Two customers win the same slot. A stale cancellation deletes the replacement booking. |
| [Organizations](specs/organizations.md) | 4 | A permission change loses existing invites or lets managers create privileged accounts. A rejected email blocks a second attempt. |
| [Billing](specs/billing.md) | 4 | The checkout redirect grants access. A stale event reactivates a canceled subscription. A second account gets the wrong entitlement. |
| [AI usage](specs/ai.md) | 6 | A broken stream consumes a credit. Replays charge twice. Five requests race for the last credit. |
| [Background jobs](specs/jobs.md) | 4 | A lost acknowledgement delivers the same report twice. A stale message runs after a manual retry. An unavailable queue strands a job. |

## Where the checks run

Each Playwright scenario starts [a local Worker](../TESTING.md) with its own D1 database, ordered SQL migrations and generated secrets. Accounts are synthetic. Chromium signs up through Better Auth. Direct API checks use the same session cookies.

For the native examples, `inspect` and `verify` run the [resource declarations](native/alchemy.run.ts) with an in-memory Alchemy stack and synthetic config. The [offline check](native/inspect.mjs) follows the Worker references to the correct D1 database and, for jobs, the queue and consumer. It checks the entry point, migrations, compatibility date, binding names and retry count against the local setup. The JSON includes configuration names only. The verifier leaves third-party stack programs unevaluated and reports `resources: null` for those variants.

- **Executed locally** — Worker HTTP, Chromium, Better Auth sessions and organization roles, Drizzle and SQL on Miniflare D1, and local Cloudflare Queue delivery and retries.
- **Simulated outside the Worker** — An inbox, a hosted checkout with signed webhook events, a streaming inference provider and a delivery destination that remembers idempotency keys. The [fixtures](fixtures/services.mjs) can reject requests, cut a stream or lose an acknowledgement.
- **Outside this run** — Cloudflare account access, Alchemy state, planning and deployment, production queue timing and real provider protocols. The example screens use plain HTML.

## Read a result

```sh
npm run -s bench -- verify --app ai --repeat 3 --json
npm run test:harness
node benchmarks/controls.mjs
```

With `--json`, diagnostics go to stderr and stdout carries the result. Every verification gets a new directory under `benchmarks/results/`.

- Open `report.html` for the test-time chart. Expand an app to see individual scenarios and its rerun command. Test time measures execution of the checks. It says nothing about how long a builder spent coding.
- Read `summary.json` for the source fingerprint, environment, services, checks and problems. The fingerprint covers the selected app variant, testing helper, evaluator, briefs, fixtures, configuration and dependency lockfile.
- Use `playwright.json` and artifacts locally to debug failures. They can contain request data. Keep them private.

A failed type check, invalid native resource wiring, runner error, missing coverage, skipped case, unexpected outcome, retry or source change fails verification. The separate [harness tests](checks.test.mjs) cover scoring, inspection, report escaping, isolated sandboxes and the permission helper. They compare the migrated columns, simple defaults, primary keys and unique constraints of the seven application tables to Drizzle. Better Auth manages its own table definitions.

The [control run](controls.mjs) first verifies a disposable copy, then changes one rule in each application and reruns the same tests. It succeeds only if the designated scenarios reject all six defects. It writes `controls.json` and removes its temporary copy.

## Change a running organization app

> Let managers invite members. Only admins may invite managers. Preserve existing memberships and pending invitations.

The [organization suite](tests/organizations.spec.mjs) loads the [previous policy](fixtures/admin-only.ts) and creates two teams, an admin, a manager and a pending invitation. It verifies a denial, reloads the Worker with the [new policy](native/organizations/policy.ts), and keeps the same origin, database and signed-in browsers. It exercises the allowed request through HTTP and the UI, rejects attempts to assign a different role or cross teams, and accepts the original invitation. This is a code change on populated data. The reload does not migrate the schema.

## Compare a new implementation

1. Freeze the brief, evaluation checks, lockfile, browser, agent settings, time budget and starting files. Give each builder the brief and allowed starting files only. Keep evaluation checks outside the builder's copy.
2. Record start time, first submission, first successful verification, failed attempts, interventions and missing capabilities. Preserve failed builds. Record token use only when measured.
3. Put the candidate in `benchmarks/<variant>/`. Supply `worker.ts`, an ordered `migrations/` directory and `alchemy.run.ts` alongside the app modules. Match the [Worker bindings](native/worker.ts) and [provider contract](fixtures/services.mjs). The organization upgrade fixture swaps the import `./policy` for the previous role table. Keep that seam or supply an equivalent evaluator fixture before freezing the checks.
4. Run `npm run bench -- verify --variant candidate --app jobs` for a variant named `candidate`. The verifier type-checks the selected variant and shared code. Compare outcomes against the same checks, even on a failed build.
5. Compare completion rate first. Then compare time to a verified result and human interventions. Use at least three independent builds per condition. `--repeat` measures test stability on one submission.

Read the [first pilot](PILOT.md) and the [six-app findings](FINDINGS.md) for results and remaining gaps.
