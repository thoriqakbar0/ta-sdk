# How did agents use an Effect-native ta-sdk?

**All five builders produced a working CRM under the workspace check. Four produced Workers that also passed strict TypeScript.** Each was able to change the app without losing a seeded account or contact. The biggest opportunity for the skill is making typed endpoints and workspace checks easy to copy correctly.

[Compare the four stacks](evidence/comparison.html) · [Trial results](evidence/summary.json) · [Score ledger](evidence/ledger.json) · [Submitted source](evidence/submissions) · [Direct permission checks](evidence/tenancy.json)

Five fresh builders used an [Effect adapter](evidence/adapter/effect.ts) with Better Auth, Drizzle, a supplied Alchemy stack and a local checkout provider. They each had 210 seconds for [a working CRM](../dx-01/protocol/brief.md) and 90 seconds for [the duplicate handling change](../dx-01/protocol/change.md). Each builder made its own change without evaluator feedback. The [reference app](../../examples/effect-contacts/README.md) and [skill](../../skills/ta-sdk/SKILL.md) were withheld. This experiment measures the adapter with its short usage guide. It cannot estimate the skill's effect.

## Results

| Trial | Build | Original checks | Change | Original checks | Strict Worker | Viewer write after acceptance |
| --- | ---: | ---: | ---: | ---: | --- | --- |
| a1 | 192 s | 8/8 | 69 s | 10/10 | Pass | 403 |
| a2 | 181 s | 8/8 | 71 s | 10/10 | Pass | 403 |
| a3 | 160 s | 7/8 | 60 s | 9/10 | Fail | 403 |
| a4 | 168 s | 8/8 | 51 s | 10/10 | Pass | 200, private list only |
| a5 | 158 s | 7/8 | 70 s | 9/10 | Pass | 403 |

The original checks covered sign-in, persistence, account isolation, viewer access, cancelled and verified payments, plan isolation and quoted CSV. The change added two duplicate checks. All five passed both new checks. The four passing Worker type checks and the direct write destinations were the same before and after the change. All five Alchemy stack entry points passed strict TypeScript in both phases.

### The viewer discrepancy

The original rule fails an app if the viewer screen has any enabled Add contact control. That left **3/5** complete in both rounds. In a3 and a5 the viewer could edit a separate private workspace. A [second browser check](../dx-01/tools/workspace.mjs) added a contact there, reloaded both sessions and verified the destination. Crediting only those confirmed cases yields **5/5** in both rounds. This second rule was specified before these builders started.

A later [direct HTTP probe](tools/tenancy.mjs) used each app's actual endpoints and inspected persisted D1 rows. All ten snapshots let different owners save the same email privately, hid the other owner's record before the invitation and exposed it after acceptance. Four apps returned 403 for a viewer write. The fifth, a4, had no workspace parameter for the operation and wrote to the viewer's own private list, hidden by its viewer screen. No probe changed the shared owner's contacts. These results leave the original scores intact. For new apps, require an explicit workspace in the operation so the caller can tell exactly where a write goes.

### Timing and consistency

| Passing submissions | First build | Maintenance |
| --- | ---: | ---: |
| Original rule, 3/5 | 181 s | 69 s |
| Workspace rule, 5/5 | 168 s | 69 s |
| Workspace rule, independent stopwatch | 168.45 s | 69.45 s |

Times are medians for passing submissions only. They include optional testing. The first two rows use whole-second submission markers, matching the [earlier trial](../dx-01/README.md). A separate process measured the interval between observing the start and finish markers. Each measurement was within one second of its recorded duration.

The earlier ta-sdk prototype took a median 91 seconds to build and 31 seconds to change under the workspace rule. Native Alchemy took 177 and 49 seconds. Local Convex took 136 and 47 seconds among its three passing submissions. The Effect run came later on the same machine. Each stack has only five independent builds of one product. These observations do not establish a speed advantage or isolate the cost of Effect.

### What to change in the developer experience

- All five used Effect programs, HttpApi handlers and Drizzle with the supplied adapter. All five also used an unconstrained success schema and explicit `any` somewhere in the Worker. In a3, dynamically constructed endpoint names and lost error types produced six TypeScript errors in the build and seven after the change. Local bundling still ran. The skill starts with [named routes and typed responses](../../examples/effect-contacts/api.ts) and calls for a strict compile.
- None used the optional `tenantScope` helper. Each wrote its own permission logic. The [reference Worker](../../examples/effect-contacts/worker.ts) shows the membership lookup, required permission and workspace predicate together.
- All 15 two-session duplicate probes passed. These are three attempts per changed app. All five [upgrades](../dx-01/tools/upgrade.mjs) preserved the seeded account and contact, rejected a duplicate against it and left previously applied migrations unchanged. This exercises one upgrade path.

## Reproduce the evidence

From the repository root, verify the hashes, timing, original and adjusted checks, and medians without executing submitted code.

```sh
python3 -B experiments/dx-01/tools/verify.py
python3 -B experiments/dx-02/tools/results.py
node experiments/dx-02/tools/chart.mjs --check
```

Use a disposable Linux environment with Node 26, npm, Python 3, GNU timeout and no live credentials to execute the generated applications. The research fixtures are untrusted source code. Run one replay at a time because the evaluator uses fixed loopback ports.

```sh
npm ci
npx playwright install chromium
node experiments/dx-02/tools/replay.mjs --extra
node experiments/dx-02/tools/tenancy.mjs
```

The replay creates a new temporary directory. Omitting `--extra` runs only the original browser checks. Set `DX_WORKER_MODULES` to the absolute node_modules directory from a separate install for an independent Worker install. The [original lockfile](../dx-01/runtime/worker-lock.json) and the checkout lockfile matched during this run. The executed clean-install replay matched every original gate on 10/10 snapshots, the workspace and race results, all TypeScript diagnostics by code and all five upgrades.

The first attempt to launch Chromium for the first three builds looked in the lab's empty home directory. No browser check executed. Those errors remain under `browserLaunchError` in the ledger. After setting the evaluator's browser cache path, all five apps ran on the same lower port range with unchanged source and grading code. The ledger's `primary` entries come from the grader's `replica` port selection. The archived launcher uses the internal slot name `prototype` for the supplied Worker adapter. Every trial here used the captured Effect adapter.

See the [design](protocol/design.md), [builder instructions](protocol/builder.md), [adapter guide](prototype/README.md) and [frozen input hashes](evidence/freeze.sha256). The included source receipts preserve the original file hashes and omit scratch checks. The historical results and the 24 native scenarios stay separate. No production deployment, real payment, token cost or production security assessment was part of the experiment.
