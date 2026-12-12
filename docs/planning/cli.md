# The ta CLI

[Product spec](../../SPEC.md#cli-and-verification) · [Batteries](batteries.md) · [Verification](verification.md) · [Throughput](benchmarks.md)

**Target contract for `@ta-sdk/cli`.** Every operation available to an operator in Admin should have a CLI equivalent with the same authorization and business rules. A coding agent should be able to discover the command, preview a change, apply it and verify the result without opening a dashboard.

## What runs today

Use Node 26 in this checkout. The binary is [bin/ta.mjs](../../bin/ta.mjs). Run `node bin/ta.mjs list --json` for the current catalog or `npm run -s ta -- help flag:check` for one command.

| Available group | Current behavior |
| --- | --- |
| `list`, `help [COMMAND]` | List command signatures or show one signature |
| `make:app NAME`, `dev NAME`, `test:app NAME` | Generate, start or test an example under `examples/` |
| `make:flag`, `flag:*` | [File-backed flag commands](../../examples/flags/README.md#cli-reference) for creation, inspection, editing, evaluation and simulation |
| `make:dst NAME`, `dst:run FILE --seed N` | Generate and run a trusted scenario with injected time and randomness |
| `check`, `test [SUITE]` | Type-check or run local suites |
| `inspect --app NAME`, `verify --app NAME [--repeat N]` | Inspect or verify a native benchmark fixture |

The existing `npm run bench` runs functional fixtures. The proposed `ta bench` measures throughput. Current output formats vary by command. Everything below specifies future behavior.

## First ten minutes

```sh
ta new crm
cd crm
ta add tenancy
ta make:model Contact --scope workspace
ta add flags
ta migrate
ta seed
ta make:flag new-inbox --scope workspace --rollout 10 --enabled
ta flag:check new-inbox --workspace acme --json
ta inspect --json
ta verify
ta dev
```

The [starter conventions](conventions.md) give a personal app a working local flow with just `ta new todo`, `cd todo` and `ta dev`. Only the disposable starter fixture is initialized automatically. The longer CRM example explicitly enables a flag, applies reviewed local migrations and seeds the `acme` fixture explicitly. The generated contact starts private to the server until operations, grants and API exposure are selected. A personal app can skip tenancy. The CLI prints changed paths, any pending migrations and the next verification command. Installing a battery never applies a migration or deploys resources implicitly.

## Command grammar

Use `ta VERB [TARGET]` for operations across the app. Use `ta GROUP:VERB [TARGET]` for a specific capability. Generators use `ta make:KIND NAME`. Keep the same spelling in documentation, Admin's copy-command action and generated agent instructions.

| Job | Target commands | Expected result |
| --- | --- | --- |
| Discover | `ta list`, `ta help COMMAND`, `ta doctor` | Installed capabilities, arguments, examples, prerequisites and missing tools |
| Create | `ta new NAME [--headless]` | Create a standalone app in a new directory. Keep `make:app` for repository examples |
| Manage packages | `ta add NAME`, `ta update NAME`, `ta remove NAME` | Resolve scoped packages, preview file and dependency changes, preserve edits and data |
| Inspect | `ta inspect`, `ta inspect tenancy`, `ta inspect --model Contact` | Locate owners, models, rules, public operations, consumers, bindings, tests and generated files |
| Generate | `ta make:model Contact`, `ta make:rule Workspace`, `ta make:page contacts` | Create `models/contact.ts`, `rules/workspace.ts` or `app/contacts/page.tsx` |
| Generate work | `ta make:job`, `ta make:workflow`, `ta make:mail`, `ta make:test`, `ta make:dst`, `ta make:bench` | Write the requested source file, matching check and any required local registration in one reviewable diff |
| Explore | `ta tinker`, `ta tinker --eval EXPR --json` | Evaluate a trusted expression against local fixtures with explicit identity and redacted output |
| Run | `ta dev`, `ta admin` | Start the app and configured local console, or just the authenticated console. Print addresses and stage |
| Manage data | `ta migrate:status`, `ta migrate`, `ta seed`, `ta reset` | Show pending SQL, apply reviewed changes, seed fixtures or reset a disposable local database |
| Move data | `ta db:compat postgres`, `ta db:plan postgres`, `ta db:migrate postgres`, `ta db:verify postgres` | [Check, plan, copy and reconcile](database.md#moving-a-populated-app) across engines. Never switch live traffic implicitly |
| Operate | `ta user:show USER --workspace TEAM`, `ta flag:check`, `ta flag:history`, `ta flag:analytics` | Use the same scoped queries and redaction as Admin. Report missing data explicitly |
| Diagnose | `ta logs`, `ta trace ID`, `ta job:show ID`, `ta job:retry ID` | Follow a request through its effects. Preserve the original delivery identity when retrying |
| Verify | `ta check`, `ta test`, `ta dst:run FILE --seed N`, `ta verify` | Run individual checks or the app's declared verification suite. Report missing coverage |
| Measure | `ta bench NAME`, `ta bench:compare RUN_A RUN_B` | Produce a [Markdown throughput report](benchmarks.md#report-format) for a run or comparison |
| Release | `ta preview --stage NAME`, `ta deploy --stage NAME` | Delegate to Alchemy with a named stage and reviewable resource changes |

Always generate kebab-case file and directory names across generators. Default to `~/` for app-root imports, for example `import * as SalesLead from '~/models/sales-lead'`. In standalone starters, map `"~/*": ["./*"]` in TypeScript paths and resolve the same alias in the build and test runners. Keep package names intact.

### What the generator decides

- `ta make:model Todo` creates a personal record model and a matching isolation test. Generate the stable model key, imports and local test setup. Keep new operations server-only. Generate private fields unless explicitly marked readable or editable. Never infer exposure from a column name or `--all`. Show how to review grants, API exposure and pending schema changes.
- `ta make:model Contact --scope workspace` uses the configured membership authority. If it is missing, suggest `ta add tenancy` and stop before writing. Require explicit rules for global scope. Never guess from the installed packages.
- `ta inspect --model Contact --json` traces the [resolved defaults](conventions.md#how-a-default-changes) and the source of overrides. `ta check` rejects missing grants, unavailable adapter capabilities, orphaned registrations and incomplete public contracts.
- `ta db:compat` reports every blocked or unreviewed dependency. Return 1 for known incompatibility and 5 for incomplete evidence alone. A stale plan returns 4. Include the exact affected paths and a safe next step.

### Generators and Tinker

```sh
ta make:model Contact --scope workspace --all --dry-run
ta make:model Contact --scope workspace --all
ta migrate
ta seed --scenario enterprise --seed 42
ta tinker
ta tinker --eval 'await Contact.count()' --json
```

Review the model fields, policy and migration before running `ta migrate`. The example assumes a configured workspace authority, a registered enterprise seeder and an authorized local fixture actor. In a personal app use `ta make:model Todo --all`.

| Generator | Output in the app |
| --- | --- |
| `make:model Contact --all` | `models/contact.ts`, `rules/contact.ts`, `factories/contact.ts`, `migrations/<dialect>/<next>-create-contact.sql` and `tests/contact.test.ts` |
| `make:policy Contact`, `make:factory Contact` | Generate the corresponding rule or factory independently |
| `make:job SendWelcome`, `make:workflow Onboarding` | `jobs/send-welcome.ts`, `workflows/onboarding.ts`, fixture and replay checks |
| `make:mail Welcome`, `make:notification InvoicePaid` | `mail/welcome.tsx`, `notifications/invoice-paid.ts` and local rendering or delivery checks |

`--all` bundles editable server files and tests. Never generate a controller, publish an endpoint, grant roles, send mail or apply SQL. Use the same generators and conflict checks as individual commands. A new policy grants no additional access. A missing trigger, unresolved policy mapping or incomplete schema appears in `ta check`. Preview every path, including registration edits. Reject a conflicting path before writing any part of the bundle.

Tinker loads app-registered server references for the selected local actor and workspace. Show the context on entry and include it in JSON. Require selection if ambiguous. The example counts only accessible contacts. Use the normal authorization path and local fakes for outbound services. Verify that a viewer's denied mutation leaves stored state unchanged.

Treat expressions as trusted developer code with the privileges of the local process. Use a disposable environment with synthetic data and no production credentials. Never evaluate untrusted input. Reject remote stages for the initial version. Remote inspection goes through authorized typed commands. In JSON mode accept a single expression, exit after evaluation and report failures with the standard envelope.

### Model name resolution

Use one resolver for `ta make:model`, `ta inspect --model` and every command accepting a model name. Within the selected app, compare names ignoring case, hyphens and underscores. Resolve existing names before deriving a new spelling. Return the canonical key and exact source path in previews and JSON.

| First input | Model key | File | Suggested import alias |
| --- | --- | --- | --- |
| `contact`, `Contact`, `CONTACT` | `contact` | `models/contact.ts` | `Contact` |
| `sales-lead`, `SALES_LEAD`, `salesLead`, `SalesLead` | `salesLead` | `models/sales-lead.ts` | `SalesLead` |

For new names, split on separators, lower-to-upper transitions and acronym boundaries (`APIKey` becomes `apiKey` in `models/api-key.ts`). Treat an unseparated all-lowercase or all-uppercase name as one word. Prefer `sales-lead` when generating a new multiword name. Once `salesLead` exists, even `SALESLEAD` finds it. Never guess plurals or rename existing files. Reject paths and invalid identifiers.

An existing model file or split model directory blocks duplicate generation. If several sources match, list all candidates and fail with exit 4 before writing. Apply the same rules on case-sensitive and case-insensitive filesystems. This convenience only applies to model arguments. Preserve exact TypeScript imports, operation names and user data.

### Command ownership

Core owns the global verbs, help, output and exit codes. Batteries register command names, argument schemas, capabilities, side effects and handlers. Discover commands from explicit app registration. Reject duplicate names before execution. A third-party package must not silently replace a built-in command.

`ta list --json` should expose command owners, required arguments, option types, defaults, examples, whether a command writes data, and which flags it supports. Help and discovery must work offline without cloud credentials. Missing batteries should produce a suggested install command without installing anything.

## Execution contract

- Resolve the app from the working directory or `--cwd PATH`. Show the resolved app and stage in previews. Ambiguous targets fail before writes.
- Use `--dry-run` to calculate the same plan used by a mutation, including file conflicts, dependencies, data impact and required grants. Redact secrets. A preview must not change the target.
- Keep local commands local by default. Remote writes require an explicit `--stage` and an authorized identity. Require explicit confirmation for destructive operations. Limit `reset` to disposable local fixtures. No prompt in `--json` mode.
- Return one JSON document on stdout with `--json`. Route logs and progress to stderr. Interactive servers document their startup and shutdown behavior separately. Human-readable reports use Markdown.
- Preserve the distinction between an operation result and a failed command. A disabled flag is a successful lookup. An unknown flag, missing target or invalid configuration is an error.

### Proposed JSON and exit codes

Example of the target response for a completed flag lookup, using the first ten minutes example for workspace `acme`.

```json
{
  "version": 1,
  "command": "flag:check",
  "ok": true,
  "stage": "local",
  "data": { "name": "new-inbox", "enabled": false, "reason": "rollout", "bucket": 85 },
  "errors": [],
  "artifacts": []
}
```

On failure, return `ok: false` and errors with stable `code`, a readable `message` and an optional `path` or `hint`. Preserve useful partial results and report paths. Consumers should branch on codes. Version breaking changes and provide a migration path for existing JSON consumers.

| Exit | Meaning |
| --- | --- |
| 0 | Requested operation completed, including a valid negative lookup |
| 1 | Check failed, correctness violation or performance budget missed |
| 2 | Invalid invocation, missing input or unknown target |
| 3 | Authorization denied or required confirmation missing |
| 4 | Conflict, stale revision or incompatible dependency |
| 5 | Runtime or provider failure, or an incomplete run |

## Release checks

1. From a clean checkout, discover a command from JSON and run it using only the reported signature.
2. Preview adding tenancy, verify no writes, apply twice and check the second plan is empty. Edit a local rule and exercise an update conflict.
3. Attempt a denied Admin mutation via CLI. Compare decisions, audit records and unchanged state.
4. Run a passing test suite, a failing suite and an unknown target. Zero discovered tests must never produce a passing verification.
5. Parse JSON on success and failure. Check that progress and secrets stay out of stdout. Verify Markdown and JSON agree on results, thresholds and rerun commands.
6. Run local verification without network credentials. Confirm that deployment and load generation never start as side effects.
7. Generate `sales-lead`, inspect `SALESLEAD` and attempt to generate `Sales_Lead`. Expect one unchanged `models/sales-lead.ts` and exit 4 on duplicate creation. Repeat with a split model and check that ambiguous matches fail without writes.
