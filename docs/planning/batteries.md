# Scoped batteries and editable app code

[Product spec](../../SPEC.md#batteries-and-extension-points) · [CRM](crm.md) · [Admin](admin.md) · [Verification](verification.md)

**Product target.** Each battery combines a scoped package with optional generators. The package maintains shared behavior. The application owns the generated code and can change it on day one. The examples below describe the proposed CLI and package layout. [Current exports](../../package.json) still use the private `ta-sdk` workspace.

## Package map

| Planned packages | Responsibility |
| --- | --- |
| `@ta-sdk/core` | Minimal contracts for queries, actions, jobs and workflows backed by Alchemy and Effect |
| `@ta-sdk/db` | [Portable models](database.md), Effect-compatible field codecs, scoped operations, Drizzle adapters and migration planning |
| `@ta-sdk/auth`, `@ta-sdk/tenancy` | Better Auth integration, identity resolution, membership checks and scope enforcement |
| `@ta-sdk/billing`, `@ta-sdk/flags` | Subscription and entitlement mechanisms, independent release decisions |
| `@ta-sdk/mail`, `@ta-sdk/storage` | Delivery and storage adapters over provider bindings |
| `@ta-sdk/notifications` | [Notification channels](runtime.md#notifications), recipient preferences, receipts and retry coordination |
| `@ta-sdk/admin`, `@ta-sdk/analytics` | Shared console and event infrastructure |
| `@ta-sdk/react`, `@ta-sdk/ui` | Typed React clients and editable UI components |
| `@ta-sdk/testing`, `@ta-sdk/dst`, `@ta-sdk/cli` | Fixtures, deterministic simulation and the [ta CLI](cli.md) |
| `@ta-sdk/bench` | Explicit [throughput tests](benchmarks.md), correctness checks and Markdown reports |

These are package design targets. Registry availability and publication are unverified. A battery declares its dependencies and optional integrations. Core must work without tenancy, React, Admin or a specific payment provider. A headless installation must not pull in dashboard code. Keep native Alchemy resources and Effect Layers accessible.

Use the app's default database binding for relational batteries. A battery declares its schema changes, data owners and required capabilities once. Generate SQL for the selected dialect and check native dependencies before installation or a provider change. Reuse the app's migration path for existing projects. A package cannot silently create a second store.

From one registration, derive available CLI help, inspection, fixture checks and eligible Admin contributions. Write the imports to app-owned files. Skip missing optional integrations. An analytics event definition alone never starts recording activity.

## Tenancy is the reference battery

A personal app can use authenticated user ownership with no workspace tables, role files or membership joins. Adding shared ownership should be an explicit change.

```sh
ta add tenancy --dry-run
ta add tenancy
ta inspect tenancy --json
```

The short name resolves to `@ta-sdk/tenancy`. In a new app, the default generator proposes the following changes.

| App-owned file | What to review |
| --- | --- |
| `models/workspace.ts` | Workspace identity, name, slug and product-specific fields |
| `models/membership.ts` | Relationship between user and workspace, role and unique membership constraint |
| `rules/workspace.ts` | Named roles and permissions |
| `migrations/<dialect>/<next>-tenancy.sql` | Ordered, reviewable schema change using the app's configured migration directory |
| `admin.ts` | Explicit registration of the workspace panel when Admin is present |
| `tests/tenancy.test.ts` | Membership, cross-tenant denial, revocation and upgrade cases |

When Better Auth organizations already own membership, bind the generated model to that source. Do not create a second membership table or a second writer. Show the detected authority in the install plan. If ownership is ambiguous, require an explicit mapping before generating a migration.

```ts
// rules/workspace.ts — generated, then edited by the CRM author
import { roles } from '@ta-sdk/tenancy'

export const permissions = roles({
  owner: ['contacts.read', 'contacts.create', 'contacts.delete'],
  editor: ['contacts.read', 'contacts.create'],
  viewer: ['contacts.read'],
})
```

The generator writes the binding between these rules and the membership lookup in server code once. A model references the resulting scope and permission names. To allow editor deletion, change the editor's grants here. Avoid a second role list in the contact model or UI.

The installed package resolves the current actor and selected workspace, enforces membership and permissions, scopes persistence and supplies test fixtures. The app chooses what each role may do. The CLI should show the route from an operation to the rule, lookup, table and migration.

Existing rows need a separate ownership decision. Adding tenancy never guesses which workspace owns personal data. Plan an explicit backfill, verify row counts and cross-tenant constraints, then enforce required keys. Keep existing data accessible through its original scope until the transition succeeds.

## CLI lifecycle

| Proposed command | Required behavior |
| --- | --- |
| `ta add billing` | Resolve and pin the package. Preview dependencies, generated files, registrations, migrations and resource requirements. Applying the same plan twice produces no duplicate files or registrations. |
| `ta inspect billing` | Report installed version, linked files, customizations, dependents, tests and pending changes. |
| `ta update billing` | Compare the old template, local edits and new template. Preserve edits and show unresolved conflicts before writing. Keep applied migrations immutable. |
| `ta remove billing` | Report dependent imports and resources. Block dangling references. Detach only the selected integration and retain customized code, applied migrations, provider resources and customer data. |

Support `--json` throughout and `--dry-run` for changes. Record package version, template identity and file provenance so an agent can explain a diff. Use the package lock and generated file history for provenance. Alchemy remains authoritative for infrastructure. Package changes must never implicitly deploy, delete data or destroy resources.

## Third-party extensions

A publisher can provide `@acme/referrals` through the same interface as a first-party battery. The developer installs it by full name with `ta add @acme/referrals`.

```text
@acme/referrals/
  package.json
  src/index.ts
  src/admin.ts
  src/cli.ts
  templates/models/
  templates/rules/
  templates/components/
  templates/tests/
  migrations/
```

Expose the typed API separately from optional Admin panels, CLI commands, analytics definitions and generators. Preview the package identity, compatibility, permissions and target paths before applying changes. Reject path traversal, duplicate command or panel names and conflicting model ownership. Installing a dependency alone never exposes routes or grants privileges.

## Acceptance criteria

1. Build a personal app without tenancy. Prove that it resolves no tenancy dependency and creates no workspace storage.
2. Add tenancy twice. Verify one registration, one migration when new storage is required and one membership authority. Confirm user isolation before and after backfill.
3. Edit an app rule and update the package. Preserve that rule, surface a deliberate template conflict and leave the working tree unchanged on conflict.
4. Remove a battery with dependents. Explain the blockage. After the caller resolves references, verify retained data and no orphaned Admin entry.
5. Repeat the lifecycle with a third-party fixture, a headless app and a clean install. Confirm the SDK, CLI and Admin agree on permitted and denied operations.
