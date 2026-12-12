# Six-app findings

12 December 2026 · Local Cloudflare Workers, D1 and Chromium

**The first reusable SDK feature is a test environment.** Three builders could each write a typed feature module, but all three initially got stuck trying to start a Worker and exercise it over HTTP on their own. The recurring work was bundling the entry point, selecting a compatible runtime, applying migrations, binding providers and disposing of the environment. That work now lives in [`ta-sdk/testing`](../TESTING.md).

## Verification results

The [recorded results](evidence/2026-12-12.json) cover the same source fingerprint across a fresh install, a repeated run and the untouched control copy. The first two runs passed 24 of 24 and 72 of 72 checks respectively. All eight harness tests passed in both environments. The offline stack check followed six Workers to six distinct D1 databases, plus one queue and its consumer.

For evidence about building from scratch, see the [separate CRM experiment](../experiments/dx-01/README.md). It used 15 independent builders and a frozen prototype. The 72 checks above are three repetitions of the same 24 scenarios.

## What the builders did

The [first pilot](PILOT.md) covered CRM and booking. For billing, AI usage and jobs, separate builders received a brief, an authenticated handler contract and a UI shell. The evaluator supplied the shared Worker, authentication, deployment declarations, integration fixes and independent tests. Each builder type-checked its module. None produced a working independent HTTP check during that first task.

For the follow-up, each of the same builders received the integrated application, the testing helper and its guide in a separate copy without evaluator tests. Each wrote and ran its own script. These are rounded elapsed times from starting that follow-up to its first valid result.

| Builder's script | First invocation | Elapsed | Observed outcome |
| --- | --- | ---: | --- |
| [Billing](examples/billing.mjs) | Passed | 33 s | Checkout kept the report locked. A signed activation made the CSV available. |
| [AI usage](examples/ai.mjs) | Passed | 32 s | Two identical requests produced one provider call and one charge. |
| [Jobs](examples/jobs.mjs) | Passed | 30 s | A 503 led to a second queue attempt with the same key and one accepted delivery. |

The evaluator reran each script against a fresh install. The builders knew their apps, received integrated code and had a narrower follow-up. These observations establish that the helper was usable. They cannot establish a speedup or the cost of building a complete SaaS product.

## Change an existing team policy

A separate builder started with the admin-only version and public tests. The requested change was one entry in the [policy table](native/organizations/policy.ts). It took about seven seconds to find that entry and 3 minutes 34 seconds to demonstrate both old and new behavior.

The first HTTP 403 was misleading. Better Auth rejected the missing Origin header before it reached the permission rule. The builder corrected the request. The evaluator now checks that [the same request helper](../src/testing.ts) reaches a permitted operation, then verifies denied roles, a second organization, pending invitations, expired links and the inbox. A 403 alone would have missed the mistake.

## What failed during integration

- **Invitations** — A failed email could look successful. The app awaits delivery and cancels a rejected pending invitation so a retry can succeed.
- **Streaming** — A buffered response hid the first chunk. A broken provider stream could look like a normal end of output. The browser now checks the committed request before treating partial text as a completed draft.
- **Infrastructure** — In a disposable copy, setting the queue consumer's script name to the queue ID still passed TypeScript. Offline evaluation of the Alchemy declarations rejected the reference before running any browser tests.
- **Data** — Dropping the CRM owner and email uniqueness index from a temporary D1 database made the Drizzle comparison fail. This check is part of `npm run test:harness`.

## What the controls caught

The [control script](controls.mjs) verified the untouched applications, changed one rule per app in a temporary copy, and ran all 24 scenarios again. All six intended checks caught their defect. Eight scenarios failed in total because the jobs defect affected three cases.

| App | Deliberate regression | Evidence that exposed it |
| --- | --- | --- |
| CRM | Omit the seller check on a stage change | Another account could mark a contact won. |
| Booking | Match cancellation by ID alone | A different customer could release the slot. |
| Organizations | Let managers invite managers on the server | The form still hid the choice, but a signed-in API request succeeded. |
| Billing | Apply older subscription versions | An out-of-order event changed the latest entitlement. |
| AI usage | Keep the reservation after provider failure | The failed generation still held a credit. |
| Jobs | Give up after two failed deliveries | The stored attempt count and retry behavior changed. |

In a separate CLI check, a variant with a TypeScript error returned a nonzero exit and a JSON failure with zero browser checks. A valid candidate in the same checkout still passed all three booking scenarios.

## How to reproduce

```sh
npm ci
npx playwright install chromium
npm run test:harness
npm test
npm run -s bench -- verify --repeat 3 --json
node benchmarks/controls.mjs
```

The [scenario list and comparison protocol](README.md) describe the fixtures, scoring and interpretation of repeated runs. The browser suite measures functional behavior on a fixed implementation. It uses plain HTML, a local inbox, simulated billing and inference, and an idempotent delivery recorder. It does not measure UI quality, real provider behavior, production deployment or independent full-app build success.
