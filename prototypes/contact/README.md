# Contact prototype

Creates and lists a Contact through `@alchemy.run/domain`, stores it with
Drizzle's Effect drivers, and runs the same tests on SQLite and local D1.
It answers questions for Phase 1. It is not a package to build on.

Run it with `pnpm test` and `pnpm typecheck`.

## What works

- `drizzle-orm` 1.0.0-rc.6 has Effect drivers for Node SQLite and D1, and works
  with `effect` 4.2.1. The stable 0.45 release does not list `effect` as a peer.
- One store implementation serves both databases.
- One middleware checks every operation. A caller without a grant is refused
  before the handler or the store runs, and a revoked grant stops the next call.
- The workspace comes from the verified actor, never from the input.

The access check runs on calls through a Domain Api, including in-process ones.
Sending a command straight to an aggregate skips it, so SDK helpers such as
`Contact.create` must go through an Api client.

## Gaps against SPEC.md

Domain keeps its own event log as the source of truth. It fills SQL tables
afterwards, through a projection. Two tests record what follows:

1. **Unique fields.** A duplicate email is accepted. The database then refuses
   the row in the background, so the caller sees success and the contact is
   missing. A read that waits for that write (`atLeast`) keeps waiting. From
   Domain's source, durable hosts retry the refused row every 10 seconds with
   no limit found. That was read, not run. Other contacts are not blocked.
   SPEC 02.6 needs the caller to be refused.
2. **Durability.** `Domain.InMemory` loses its events on restart while the rows
   stay, so an existing ID is accepted again. Domain's durable hosts are
   Cloudflare, Rivet and Effect Cluster. None is a plain Node process with a
   SQLite file.

## Smaller notes

- Domain's receipt type does not fit its own `atLeast` option when
  `exactOptionalPropertyTypes` is on, so that flag is off.
- D1 reports a unique violation as `UnknownError`. SQLite reports
  `UniqueViolation`. Adapters must map both to one SDK error.
- Miniflare supplies local D1 in tests only.
