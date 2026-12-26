# The ta command

```sh
pnpm ta --help
```

`ta` creates model files and checks a developer [catalog](../../packages/interop/README.md). Run
`pnpm ta` from the SDK repository root or `pnpm exec ta` from an app that uses
`@ta-sdk/cli`. With no arguments, the command prints help.

Use `ta check` and `ta inspect` only in a trusted directory. Both commands execute
`ta.config.ts` from the current directory. The file must export `catalog`.

On failure, the CLI writes the error to standard error and exits with code 1.

## `ta inspect Page`

Prints a JSON object that describes one model’s operations. Replace `Page` with the
model name.

The command runs [`ta check`](#ta-check) first. The output includes only
operations in the catalog’s `grants`. A hidden or unknown model returns
an empty `operations` array. Model names must use PascalCase.

```sh
pnpm exec ta inspect Contact
```

The output has `model` and `operations`. Each operation has its `name`, `kind`
and [outline](../../packages/core/README.md).

## `ta check`

Validates the catalog. On success, the command prints `Catalog checked.` The check
detects two configuration errors.

- `Duplicate operation name.` means two operations have the same name.
- `Unknown operation: X` means the catalog grants access to a description that does not exist.

The command does not open a database or check user permissions.

```sh
pnpm exec ta check
```

## `ta make:model Page`

Creates `Page.ts` in the current directory with one editable field, `name`.
The model name must use PascalCase. If the file already exists, the command
exits with an error. It does not load `ta.config.ts`, change database tables,
or assign permissions.

```sh
pnpm exec ta make:model Invoice
```

The command prints `Created Invoice.ts`.

## `ta new contacts`

Run `pnpm ta new contacts` at the checkout root to create a local app.
Use a lowercase folder name. The CLI refuses to overwrite an existing directory.
Inside the app, `pnpm ta make:model Contact` writes `models/Contact.ts`.
Only the starter’s Contact model has local create and list grants by default.

## `ta tinker`

Run `pnpm ta tinker` in the generated app. Tinker creates the SQLite tables on
first use. It stops if the model schema changes. Keep a backup of your database.
The shell runs trusted code. Its local editor cannot sign in to a deployed app.
If the starter detects authentication settings, it refuses to use the editor.

## Open a fresh app checkout

The starter links to a local ta-sdk checkout. Git excludes those links.
With dependencies installed in the SDK checkout, run this once from a fresh
app directory. Replace `/path/to/ta-sdk` with your SDK checkout.

```sh
node /path/to/ta-sdk/packages/cli/src/starter/link.ts
pnpm ta migrate --plan
```

This restores the same package links as `ta new`. It does not install packages
or copy another developer’s database.

## `ta migrate [--plan]`

Run these commands from the app directory after creating your first model, then
again whenever you change a model’s storage. The CLI loads your model code.
Only run it in an app you trust.

```sh
pnpm ta migrate --plan
pnpm ta migrate
```

The first command previews changes without writing migration files or creating a
database. The second saves numbered SQL files and matching JSON snapshots in
`migrations/` and applies the model changes to `local.sqlite`. Keep both files
in version control. Keep the SQLite file out. If Tinker already created the
same tables, the command records the baseline without recreating them.

Define fields once in your ta-sdk model. The SDK generates Drizzle tables from
them. For example, add `priority: text.optional().editable()` to an existing
Task model. The next migration adds a nullable column. Existing tasks keep
their values and start with a null priority.

```text
New migration: 0002_models.sql
SQLite: 0002_models.sql
  + task.priority TEXT NULL
No changes applied.
```

The generator supports new tables, non-unique indexes and simple optional columns.
It stops for removals, renames, new uniqueness rules, and required columns
on existing tables. A required column needs a plan for existing rows.
The CLI cannot generate a backfill or import arbitrary hand-written SQL.
Never edit an applied migration. Restore missing files from version control.

The first SQL file includes Better Auth tables for D1. Local SQLite uses only
the model and SDK tables. A model table name cannot overlap with an auth
table such as `user` or `session`.

## `ta deploy --stage NAME [--plan]`

Preview or deploy your app’s models to Cloudflare Workers and D1 through Alchemy.
Use a Cloudflare account with a workers.dev subdomain. Test with a separate stage.

The CLI uses the same model files as Tinker. Each TypeScript file in `models/`
must export a model with the same name. For example, `models/Project.ts` exports
`Project`. The CLI loads these modules during planning. Run it in a trusted app
and keep model imports free of local credentials, data, and startup code.

The Worker exposes create and list operations to signed-in workspace owners.
For example, an app with Project and Task gets `CreateProject`, `ListProject`,
`CreateTask`, and `ListTask`. The preview lists the grants before confirmation.
Custom actions, updates, and deletes stay private.

Create `ta.deploy.json` inside your generated app. Replace the example account ID
and subdomain. **Open registration lets anyone sign up** and create a workspace.
Only use this setting if you intend to accept public signups.

```json
{
  "staging": {
    "account": "0123456789abcdef0123456789abcdef",
    "subdomain": "your-subdomain",
    "registration": "open"
  }
}
```

Supply these environment variables to the deployment process.

- `CLOUDFLARE_ACCOUNT_ID` must match the selected account.
- `CLOUDFLARE_API_TOKEN` needs access to Workers and D1 in that account.
- `BETTER_AUTH_SECRET` signs sessions. Use a distinct random value per stage.
- `ALCHEMY_STATE_PASSPHRASE` protects local deployment state. Keep it and the
  `.alchemy` directory safe for future deployments.

Use at least 32 characters for each secret. Keep credentials out of source control.

```sh
pnpm ta deploy --stage staging --plan
```

The CLI stages the Worker and migration SQL under `.ta-cloudflare/staging/`.
For a new database, you can preview the initial schema before saving it.
Run `pnpm ta migrate` before publishing. If a later model edit has no matching
migration, the preview stops and tells you to generate one.

For an existing database the preview reads Alchemy’s `__alchemy_migrations`
table in D1. It checks the ordered filenames and hashes against the app’s SQL,
then checks the actual tables and indexes against the last applied snapshot.
For example, a checkout with two migrations against a database with only the
first one applied shows the following changes.

```text
D1 crm-staging | 1 applied | 1 pending
  0002_models.sql
    + task.priority TEXT NULL
```

Missing, unreadable or conflicting history stops the command before confirmation.
This includes an interrupted first deployment that left an empty D1 database
without a verified migration. Inspect that database before attempting recovery.
A fresh checkout can show pending database changes without the original local
deployment files. Restore the matching Alchemy stack state for the complete
infrastructure plan and deployment. The CLI refuses to adopt an existing database.

Review the account, public URL, signup policy, operations and pending migrations.
The preview makes no cloud changes. Alchemy applies and records D1 migrations
only during a confirmed deployment.

```sh
pnpm ta deploy --stage staging
```

Type `deploy` at the prompt to apply the displayed plan. Cloudflare may charge
for usage. D1 starts empty. The Worker uses Better Auth sessions and gives
workspace owners access to records in their own workspace.
The deployment excludes local SQLite records and the development identity.

After deployment, the CLI prints links to the app and the Worker and D1 dashboards.
