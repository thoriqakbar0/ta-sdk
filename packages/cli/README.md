# ta

Run `pnpm ta --help` in the SDK workspace to list commands. In an app using
`@ta-sdk/cli`, run `pnpm exec ta` from the app directory.

- `ta make:model Article` creates `Article.ts` in the current folder. It accepts
  one PascalCase name and refuses to overwrite a file. It never changes tables,
  publishes code or grants access.
- `ta check` reports duplicate operation names and unknown grants.
- `ta inspect Article` prints the permitted public fields and actions as JSON.

Inspection and checks load [ta.config.ts](../interop/README.md) as trusted
local TypeScript. Generation works without a config.
