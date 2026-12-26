# Changelog

## Unreleased

- Added `json(schema)` for validated JSON fields and a projection hook for
  derived rows that commit in the same transaction as the model change.
  Custom database adapters must now supply `read({ sql, params })`.
- Moved the HTTP server and typed client to `@ta-sdk/rpc/http` and
  `@ta-sdk/rpc/client`. Use `records` to bind actions to a record revision.
- Moved application MCP tools to `@ta-sdk/rpc/agent`. Developer interop now
  exposes only read-only inspection. The local `ta` CLI checks a catalog,
  inspects a model and generates model source files.
- Extracted reusable screens, custom list layouts and row actions into the
  optional `@ta-sdk/interface` package. Import its stylesheet separately.
- Removed demo applications and their launch commands from the SDK workspace.
