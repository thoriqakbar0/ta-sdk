# Build and inspect an app with the CLI

Follow the [SQLite quickstart](../../docs/quickstart.md) to create an app and
save a contact in Tinker. Run `pnpm ta --help` at the SDK root for all commands.

After editing a model in your app, preview the SQLite changes with
`pnpm ta migrate --plan`. Run `pnpm ta migrate` to save the migration and update
local SQLite. Keep the SQL and JSON snapshots together in version control.

For Cloudflare, [configure a stage](../../docs/reference/ta.md#ta-deploy---stage-name---plan)
and run `pnpm ta deploy --stage staging --plan` to check D1 migration history.

## Check an application catalog

Only use a trusted checkout. Both `check` and `inspect` execute [the app’s
`ta.config.ts`](../interop/README.md) as TypeScript.

1. Open the directory of an app that uses `@ta-sdk/cli`.
2. Run `pnpm exec ta check`. A valid catalog prints `Catalog checked.`
3. Run `pnpm exec ta inspect Contact`. Replace `Contact` with the model name. The output lists the operations the catalog allows you to inspect.

## Create a model file

Run `pnpm exec ta make:model Page` in the destination directory. The command creates
`Page.ts` without reading the catalog. It refuses to overwrite an existing file.

See the [CLI reference](../../docs/reference/ta.md) for arguments and exit codes.
