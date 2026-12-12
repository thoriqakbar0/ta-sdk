# Convention audit

[Product spec](../../SPEC.md) · [Database](database.md) · [CLI](cli.md) · [Verification](verification.md)

**Proposed defaults.** Start with the smallest app that works locally. Ask the author once for a decision that affects customers. Reuse that decision everywhere it matters. The [Effect CRM trial](../../experiments/dx-02/README.md) found that builders skipped the optional tenant helper. Make scoped access the ordinary path, then test whether it improves results.

## What changes for an app author

| Area | Friction found | Default | When to override or stop |
| --- | --- | --- | --- |
| Starter | A new app needs a host, database, auth, UI and local fixtures before the first edit | `ta new` writes an editable Alchemy stack, local D1, Better Auth, a personal user, React, local Admin and a smoke test | `--headless` skips rendering and panels. Keep an existing stack when adding a battery |
| Discovery | Each integration asks the author to repeat imports, names and registration | Generators write ordinary named imports, references and tests once. Follow the registered dependency graph | Stop on duplicate ownership, an ambiguous target or an edited registration. No runtime directory scanning |
| Records | Authors repeat field, validation, storage and API declarations | [`@ta-sdk/db`](database.md) derives codecs, scoped keys and migration inputs. Standard operations inherit the model's `fillable` and `visible` lists | Declare ownership, writable and readable fields, grants and business validation. Use native Drizzle for specialized queries |
| Actions | Basic CRUD repeats the same handlers | Declare a scoped list or create once. Generate an editable API allowlist entry only for an explicitly selected public operation | Replace a handler behind the same export. A new export, field or file alone grants nothing |
| Identity | Callers repeatedly select actors, roles and tenant predicates | Better Auth resolves the actor. One membership authority and one rule map feed HTTP, jobs, CLI and Admin | Generate personal ownership for new models unless another scope is requested. Never infer workspace ownership from installing tenancy |
| UI and state | Each screen chooses a transport, cache and subscription strategy | `useQuery` reads the model's declared strategy. `useAction` submits its input. Use native component state and editable shadcn components | Start with snapshots. Require evidence for live updates. Share typed operations with custom clients. No mandatory controller or state library |
| Batteries | Installation repeats setup across five surfaces | `ta add` plans package, files, tests, commands and eligible local panels together. Reapplying is a no-op | Skip absent optional surfaces. Resolve conflicts before writes. Preserve app edits, data and migration history |
| Flags | A release switch can be mistaken for access control | A new flag starts off. Reuse the same evaluator and stable key across all surfaces | Explicitly choose a targeting scope. Enabling a flag never grants a permission or raises a limit |
| Admin and telemetry | A dashboard can imply platform access or automatic tracking | Include authenticated loopback Admin, declared panels and redacted diagnostics. Leave individual analytics collection off | Require separate operator grants, remote mounting and collection policy. Never expose an entire table by default |
| Billing and integrations | Each endpoint rebuilds receipt handling and retries | Generate local fakes, verified delivery handlers and a deduplication test where applicable | Supply prices, entitlement rules, event precedence, provider credentials and allowed external effects explicitly |
| Jobs and workflows | Authors wire retries, tracing, registrations and tests by hand | Generate one handler, its local wiring and a replay test. Carry actor, scope, version and delivery identity | Declare trigger, business idempotency key and effect policy. Require a durable host for resumable work |
| Infrastructure | Resource choices leak into app code | Put stage-specific providers, bindings and secret references in the Alchemy stack. Use local fixtures by default | Preview remote changes against an explicit stage. No implicit deployment, migration or provider fallback |
| Verification | Success can hide a missing suite or a simulated provider | Generate checks alongside features. `ta verify` reports evidence, missing coverage and rerun commands in Markdown and JSON | Run load, migration rehearsals and remote checks explicitly. Never count an unavailable required check as a pass |

## Smallest changes to try first

- **Add a page.** The starter supplies the session and client binding once. A page imports a public model reference directly, without a controller, and calls `useQuery(Contact.list)`. An action reports pending and failure state. The page owns rendering and local state. No view model or cache file is required.
- **Add a battery.** Run `ta add flags` followed by `ta make:flag new-inbox --scope workspace` in a shared app. The generated declaration supplies the CLI, Admin and test references. The flag stays off until enabled. No extra panel setup, tracking consent or store selection is needed for a local file.
- **Add a job.** Choose an event, queue or schedule once. Generate only the matching local trigger, typed input fixture and replay check. Leave a job with no trigger unregistered and report it in `ta check`. A schedule inherits [documented timing defaults](runtime.md#delivery-contract).
- **Change a permission.** Edit one grant in `rules/workspace.ts`. Rerun the denial cases for direct HTTP, Admin, CLI and queued work. Never synchronize duplicate role lists by hand.

## How a default changes

1. A new starter supplies defaults in editable source. An existing app keeps its explicit bindings. A generator proposes only missing wiring and shows its diff before applying it.
2. At runtime, the registered source is authoritative. A missing required binding fails with its owner and a suggested fix. No hidden manifest repairs a deleted import. CLI target flags select an app or stage without changing its policies.
3. `ta inspect --model Contact` shows the resolved scope, rule, fields, public operations, query freshness, storage adapter, consumers and checks with source locations. Mark generated defaults, overrides and unresolved dependencies. Redact secrets and customer records.
4. Replace one dependency or operation at a time. Reuse the same inferred client contract and behavioral tests. A breaking change needs a visible diff and migration plan. A generator update cannot restore a default over a local edit.

## Priority for implementation trials

1. Start with [generators](cli.md#generators-and-tinker), [policies](crm.md#contact-policy), field validation, [factories, seed scenarios, assertions and fakes](verification.md#factories-and-fakes). Prove the same-tenant viewer denial and owner success through direct operations.
2. Add [relationships](database.md#validation-and-relationships), dispatch, scheduling, notifications and local Tinker. Test cross-tenant references, interrupted delivery and isolated exploration.
3. Compare [fluent scopes](database.md#experimental-fluent-queries) against native Drizzle. Keep this optional until the comparison shows a benefit.

## Iterations to test

These are design comparisons. No new builder trials have run.

| Change request | First sketch | Proposed shorter path | Reject the shortcut if |
| --- | --- | --- | --- |
| Personal Todo | Declare a SQL table, validators, handlers and routes separately | One model, two explicitly selected operations, generated registration | A forged owner ID succeeds or adding a private field changes the response |
| Shared contacts | Install an optional scope helper and remember each predicate | Generate a workspace model, select the grants once, derive scoped access | A viewer writes, a background job bypasses membership or two workspaces cannot reuse the same email |
| Add a flag | Configure evaluation, dashboard, CLI and analytics separately | Generate one disabled flag and reuse installed surfaces | A preview records exposure or a headless app imports UI |
| Replace a screen | Recreate permissions and freshness in the component | Replace the component and reuse the typed operation | A private module reaches the client or stale tenant rows appear |
| Change a provider | Rewrite business code or assume a binding swap moves state | Replace one binding, review exceptions and rehearse a populated migration | A supported portable flow changes its public types, IDs, permissions or committed outcomes |

Keep this baseline small. Promote a shortcut only after the [comparison procedure](verification.md#next-experiment) shows equivalent behavior and fewer decisions or edits on two products. Prefer the simpler explicit version on a tie.
