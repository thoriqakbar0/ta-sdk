# Changelog

## Unreleased

- Specified [Laravel-style conveniences](SPEC.md#laravel-style-conveniences) for models, policies, jobs, schedules, notifications, testing, generators and local Tinker. Pages still call model operations directly.

- Made proposed model fields private by default. Opt in to authorized reads with `.readonly()` or reads and writes with `.editable()`.

- Specified [app-wide conventions](docs/planning/conventions.md), [portable records and database moves](docs/planning/database.md) with `@ta-sdk/db`, plus checks for preserving permissions, data and pending work.

- Unified the planned React read API under `useQuery()` with freshness defined by each model query.

- Adopted `~/` as the default app-root import convention in the standalone app spec and CRM examples.

- Specified [case-insensitive CLI model names](docs/planning/cli.md#model-name-resolution), camelCase keys, kebab-case files and duplicate detection.

- Documented the proposed [CLI contract](docs/planning/cli.md) and [throughput benchmarks](docs/planning/benchmarks.md) with a [Markdown report template](docs/planning/benchmark-report.md).
- Specified [scoped batteries](docs/planning/batteries.md), optional tenancy, editable models and rules, third-party extensions and the planned CLI lifecycle.
- Standardized the [application model convention](SPEC.md#model-convention) on singular filenames under `models/`, keeping native Alchemy Domain terminology.

- Added the [product spec](SPEC.md) with default [Admin](docs/planning/admin.md), battery panels, per-user analytics and the [feature flag design](docs/planning/feature-flags.md).
- Added [feature flags](examples/flags/README.md) with typed names, user and workspace targeting, stable rollouts, explicit overrides and a signed-in Worker example.
- Added the `ta` CLI for flag management, app generation, local development, tests and benchmark verification. Added `ta-sdk/dst` for replayable scenarios with a seeded random source and manual clock.
- Fixed the sandbox types so callers can omit unused queue and service bindings.

- Documented the [SaaS SDK plan](docs/planning/README.md), proposed CRM syntax, runtime guarantees and verification milestones.
- Added experimental `ta-sdk` imports for Alchemy Domain sessions and workspace membership, with a [team inbox example](examples/inbox/README.md) and `npm run test:inbox` covering seat limits, subscription changes, authorization and welcome jobs.
- Added the experimental [`ta-sdk/effect` Worker adapter](examples/effect-contacts/README.md) and a runnable contacts example with typed HTTP operations, Better Auth sessions, workspace permissions, Drizzle and Alchemy.
- Added a local [ta-sdk skill](skills/ta-sdk/SKILL.md) that creates an app from the tested example and guides agents through browser, API, data and infrastructure checks.
- Added an [Effect CRM experiment](experiments/dx-02/README.md) with five timed builds, five maintenance changes, a strict TypeScript audit, tenant tests and replayable results.
- Added six local SaaS examples with 24 end-to-end scenarios covering CRM, booking, organization invitations, subscription access, AI usage and background jobs.
- Added `npm run bench -- inspect` and `verify` with per-app selection, repeated checks, JSON output and an interactive HTML report.
- Added offline validation of Alchemy Worker, D1 and queue wiring and a test comparing migrated D1 tables with their Drizzle definitions.
- Added the experimental `ta-sdk/testing` workspace export to run Workers with local D1 migrations, queue bindings and provider fixtures, reload code on existing data and make signed-in browser requests.
- Added a reproducible control run that introduces six application defects in a temporary copy and checks whether the suite catches them.
- Added a separate [CRM developer experience experiment](experiments/dx-01/README.md) covering 15 independent builds and 15 follow-up changes with native Alchemy, a frozen ta-sdk prototype and local Convex. Both the original scores and the workspace-specific analysis are available.
