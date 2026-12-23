# Import checks

`pnpm test` runs both. `pnpm check:imports` runs them alone. They need Python 3.9 or later.

- **Layers:** `scripts/layers.py` reads the root `layers.json`. A package may
  import only from a lower layer.
- **Exact list:** `allowed.py` reads `allowed-imports.json`, which covers every
  planned package. An import that is not on it fails, even a downward one.
  Adding an entry is the owner's decision. The SDK dependencies in each
  `package.json` must match it too, except `@ta-sdk/testing` as a
  development dependency.

`test_checks.py` proves that each check fails on a forbidden import.

A new package joins `layers.json` in the same change, with its layer and an
alias for each export. Name test files `*.test.ts`. Any other file under
`packages/` must belong to a listed package.

| Package | Layer | Why |
| --- | --- | --- |
| `packages/core/src` | Core contracts | Every other package builds on it, so it imports none of them. |
| `packages/db/src` | Core-only building blocks | Models and storage rules. It never loads a driver. |
| `packages/db/src/sqlite`, `packages/db/src/d1` | Adapters and optional capabilities | Each loads one driver and fills the root's `Database` contract. |

`scripts/layers.py` and `assets/graph.html` are unmodified copies from the
`package-layers` skill. Change them there and copy them again.
