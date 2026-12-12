# Feature flags

See the [feature flag design notes](../../docs/planning/feature-flags.md) for proposed runtime controls, React integration and shared Admin panels. This guide covers the current local implementation.

Try a workspace rollout from the repository root with Node 26 and the locked dependencies installed. Use `node bin/ta.mjs` or `npm run -s ta --` in this private checkout. The package registers the binary as `ta`.

```sh
node bin/ta.mjs list
node bin/ta.mjs flag:list --file examples/flags/flags.json
node bin/ta.mjs flag:check new-inbox --workspace design --file examples/flags/flags.json --json
node bin/ta.mjs flag:simulate new-inbox --count 1000 --seed 42 --file examples/flags/flags.json
node bin/ta.mjs dst:run examples/flags/rollout.ts --seed 42
node bin/ta.mjs test flags
```

The example's `design` workspace lands in bucket 49. At 10% it stays off. At 50% it turns on. The sample includes `acme` and excludes `legacy` at every active percentage.

## Add a flag to your app

Run these commands from the directory that should own `flags.json`, with the CLI on your path. Alternatively, pass `--file examples/my-app/flags.json` to each command from the repo root.

```sh
ta make:flag new-inbox --scope workspace --rollout 10
ta flag:include new-inbox acme
ta flag:exclude new-inbox legacy
ta flag:enable new-inbox
ta flag:check new-inbox --workspace acme --json
ta flag:rollout new-inbox 50 --dry-run
ta flag:validate
```

Import that file in server code. Use the authenticated user and the workspace returned by a successful membership check.

```ts
import { defineFlags } from 'ta-sdk/flags'
import config from './flags.json' with { type: 'json' }

export const flags = defineFlags(config)
```

```ts
const visible = flags.enabled('new-inbox', { workspaceId: tenant.id })
const decision = flags.explain('new-inbox', { workspaceId: tenant.id })
```

For a per-user rollout, run `ta make:flag quick-search --scope user --enabled --rollout 5` and pass `{ userId: actor.id }`. The target scope determines which ID is used. A user-scoped flag follows that user across workspaces. A workspace-scoped flag gives every member the same answer.

The [Worker](worker.ts) uses the personal workspace convention where a user's ID is also their workspace ID. [Its integration test](worker.test.ts) signs up with Better Auth, presents a forged workspace selector and checks the exact response. For a shared workspace, first resolve membership as in the [contacts Worker](../effect-contacts/worker.ts). Keep flag configuration and targeting lists on the server. Return just the decisions the UI needs.

## Evaluation contract

1. Flag names use lowercase letters, digits and single separating hyphens, with a letter first. TypeScript infers names from the imported object. Effect Schema validates rules at initialization. Unexpected fields, overlapping lists, invalid percentages and malformed IDs fail validation.
2. Unknown names and disabled flags return false. A missing scoped ID also returns false. Enabling a flag never grants a permission or a paid entitlement. Check both independently.
3. An exclusion forces off. An inclusion forces on. Otherwise compare the stable bucket, 0 through 99, with the integer rollout percentage. The default is 100. A rollout of zero still permits the inclusion list. Use `flag:disable` to turn off the whole flag.
4. Bucket version 1 hashes the UTF-8 JSON array of name, scope and ID with 32-bit FNV-1a and takes the unsigned remainder modulo 100. Increasing the percentage preserves the existing cohort. This is deterministic sampling, not a guarantee of exact counts for small groups.
5. An evaluation uses a snapshot. Commit the JSON change and rebuild or reload its consumer. There is no remote control plane, polling, provider call or automatic live update. Renaming a flag changes its cohort.

## CLI reference

Every flag command supports `--file` and `--json`. Edits accept `--dry-run`. Files contain only flag definitions. Edits validate the complete result, serialize CLI writers with a sibling lock and replace the file atomically. If a crash leaves a lock, confirm its recorded process has stopped before removing it.

| Command | Behavior |
| --- | --- |
| `make:flag NAME` | Create a disabled workspace flag. Optional `--scope user`, `--enabled`, `--rollout N` |
| `flag:list`, `flag:show NAME`, `flag:validate` | Inspect the config or check all rules |
| `flag:enable NAME`, `flag:disable NAME` | Change the master switch while preserving rollout and overrides |
| `flag:rollout NAME N` | Set 0–100 without changing the master switch |
| `flag:include NAME ID`, `flag:exclude NAME ID`, `flag:clear NAME ID` | Move a target between overrides or return it to normal evaluation |
| `flag:check NAME --workspace ID` | Explain one decision. Use `--user ID` for user scope. An off decision succeeds, a malformed invocation fails |
| `flag:simulate NAME --seed N --count N` | Evaluate synthetic targets with a replayable seed. No customer data is sampled |
| `flag:delete NAME --confirm` | Remove a rule after checking its callers. Use `--dry-run` to preview |

## Deterministic simulation testing

`ta-sdk/dst` supplies an isolated, seeded random sequence and a clock starting at zero milliseconds. [The rollout scenario](rollout.ts) simulates four rollout stages over three days, checks agreement between teammates and verifies that expanding a rollout keeps the earlier cohort.

```sh
ta make:dst rollout
ta dst:run simulations/rollout.ts --seed 42 --json
```

A scenario exports a default function that receives `simulation(seed)`. It can call `sim.random()`, `sim.now()` and `sim.advance(ms)`. Return a serializable result and throw on failed assertions. Use an unsigned 32-bit seed and run only trusted scenario files. The CLI runs local code with your environment. Keep stdout free of extra logging for JSON consumers.

Only dependencies that consume the supplied clock and random source replay deterministically. Network, operating system time, timers, queue delivery and concurrency remain under the host's control. Use Alchemy Stories to test Domain scheduling and real Worker tests to check integration boundaries.
