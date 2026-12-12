# First pilot

**Question** — Can the harness catch a broken SaaS rule even when a normal browser journey succeeds?

Two independent builders received the [CRM](specs/crm.md) and [booking](specs/booking.md) briefs respectively. Each implemented a signed-in UI and a handler accepting a request, D1 binding and authenticated user ID. The evaluator supplied Better Auth, Alchemy configuration, local runtime, test accounts and independent checks. No builder saw the evaluation tests.

## Negative control

In a disposable copy, the evaluator changed the booking delete query to match the reservation ID alone, dropping its owner condition. The original browser journey passed. The concurrent booking scenario failed when another account received HTTP 204 on cancellation. The harness returned a nonzero exit code. This demonstrates why the UI journey and direct server assertions belong together.

## Design decision

Keep the reusable surface small for now. Both apps need an authenticated request, a database binding and a repeatable way to start from an empty database. The rules for uniqueness differ. In CRM the same email can exist under two owners. For booking the same slot must exclude every other owner. Keep those constraints in app code and the database.

Astra's assessment identified the biggest gap in this experiment. Builders inherited a working authentication boundary and were given a file contract. They did not discover how to add a policy to an existing app, integrate auth themselves or operate infrastructure. The [organization change brief](README.md#change-a-running-organization-app) targets the first gap.

There is one build per app. These results do not establish developer speed, cost, first-attempt completion rate or an advantage over the underlying libraries.

## Reproduction

All six scenarios passed three times with `npm test -- --repeat 3` (18 checks). A separate fresh copy passed all six after `npm ci` and `npm test`. Both runs used the same source fingerprint, `699538e25a7db46efb7ed2504cf22a8568e3c48b609d39e4ab2e48e9cde76adb`. Cloud deployment was not exercised.
