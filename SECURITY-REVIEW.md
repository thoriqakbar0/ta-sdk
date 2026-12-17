# Security review of the ta-sdk design

Reviewed the working [spec](SPEC.md) through 05.18.3, the locked
[roadmap](TODO.md) entries and local AEL contracts. This is a design review.
No running SDK, deployed provider or credential was tested. Only decisions
marked locked are accepted. Priorities reflect potential impact if a contract is
implemented without the missing check.

## Keep these protections

Keep explicit public registration separate from permission checks. Preserve
private fields by default, server-derived scope, per-branch grants and one
Domain path across HTTP, CLI, Admin and jobs. Keep atomic decisions separate
from workflows. Preserve reviewed migration history, isolated stages and
explicit tenant moves. Verify these properties through direct server calls
even when a UI hides the operation.

## Resolve before using real tenant data

### SEC-01 — Explicit placement across logical databases (locked)

05.17.4.1–2 now reject missing assignments as well as duplicates. This
prevents an omitted model from silently landing in the wrong region.
Runtime verification remains pending.

Keep single-database setup automatic. In a multi-database app require exactly
one assignment for each registered persistent model, including models meant
for the default. Validate the complete model inventory before generating SQL
or serving traffic. Refuse unknown models at runtime. Name the model and
configuration file in the diagnostic. Remove Contact from the CRM exports
while keeping its operation registered. Expect no table or write in default.
See [OWASP tenant isolation][ref1].

### SEC-02 — Field privacy must survive indirect queries (locked)

Generic query permissions follow current field read access and may be
restricted further. Derived disclosure requires its own authorized operation.
Runtime verification remains pending for 01–04 and 05.1–16.
Reject unauthorized query paths before evaluation. Keep trusted server
predicates separate from caller-controlled expressions. With two contacts
differing only in private notes, verify identical public results and errors.
Test bulk failure IDs, unique conflicts and history under a second branch.
See [OWASP authorization][ref2].

### SEC-03 — Reused connections must shed request state (locked)

05.17.4.5 requires request-local authority and verified cleanup for both
managed and supplied clients. Runtime verification remains pending. Scope
reuse by stage, target, credential and privilege. Reset before reuse or discard
the connection if cleanup fails. With a one-connection pool, interrupt a
privileged request and run a restricted request on the same pool. Check
both results and active database role. Give runtime, provisioning and
migration identities only their required privileges through Alchemy.
See [OWASP database security][ref3].

### SEC-04 — Authorize the exact deployment or recovery plan (locked)

Provisioning, moves, migrations and recovery now share immutable plans
and risk-based policy. Verify approval binds the actor, stage, target,
artifact digest and expected placement or schema revision. Recheck before
irreversible steps. Change one input after approval and verify execution
stops before mutation. A dev command must refuse a production target even
if its stage label says local. Reject arbitrary provider names, paths and
credentials supplied by clients. Keep restore permissions separate from
backup creation. Test a sanitized restore into isolated storage with live
credentials stripped, outbound jobs disabled and revoked grants reconciled.

### SEC-05 — Revocation covers cached and pending results (locked)

SEC-05 combines ongoing checks, authoritative revisions, reactive
invalidation and short-lived leases. Runtime verification remains pending.
Test logout, session expiry, field changes and stale placements. Bind
opaque handles to their permitted context. Recheck current output permissions
before replay. Pause a watch, remove one field grant and resume. No old
snapshot, retry or reconnect may disclose the field. An unavailable
authorization source must stop disclosure. Verify session expiry even
without a data write. See [OWASP WebSocket security][ref4].

## Resolve before enabling each surface

### SEC-06 · Identity, CLI and Admin

**SEC-06.1 locked.** Enforce the effective actor's grants, executor
capabilities and delegation together. Test that revoking any one blocks
delayed delivery.

**SEC-06.2 locked.** Apply context-aware profiles over Better Auth.
Verify that passive traffic and renewal cannot bypass expiry or freshness.

**SEC-06.2.1 locked.** Default to balanced. Test every profile at each
deadline and verify that extended never relaxes privileged limits.

**SEC-06.2.2 locked.** Use the identity database or an explicitly configured
server-side store. Disable session-data cookie caching by default. Test
revocation and storage outages before tenant routing in both modes.

**SEC-06.2.3 locked.** Verify ownership of session management references,
credential redaction and atomic enforcement of optional session limits.
Runtime checks and admission behavior at the configured limit remain open.

**SEC-06.2.4 locked.** Verify current, selected, other and global revocation.
Test credential changes, scoped grant loss and offline logout separately.
Stricter app policies must preserve the mandatory revocation rules.

**SEC-06.3 locked.** Verify offline use without login and independent
application and infrastructure permissions. Test browser and device login, invalid callbacks and
revocation. Verify CI cannot inherit an interactive operator's credentials.

**SEC-06.3.1 locked.** Reject silent credential fallback after denial.
Inspect events for secrets. Reject forged or wrong-stage provider reports
and verify repeated delivery cannot repeat containment.

**SEC-06.3.2 locked.** Run concurrent scopes for different tenants.
Reject conflicting targets and foreign branches. Verify exit restores
the caller's context and a temporary scope cannot bypass SEC-04.

**SEC-06.3.3 locked.** Run the same unauthorized operation from a script
and a coding tool. Expect identical denial without an interactive prompt.
Test missing secret bindings and check output and evidence for leaks.

Define service identity scope and operator elevation. For
browser access, validate allowed hosts and origins and protect
cookie-authenticated writes against CSRF. Verify that a foreign origin
cannot change local Admin state and that a workspace owner without operator
rights cannot invoke management operations. See [OWASP CSRF
prevention][ref5].

### SEC-07 · Events, retries and compensation

Require allowed event fields, safe error details and retention across audit,
receipts, backups and analytics. Reauthorize compensation and delayed
external delivery. Trace a failed, retried command with synthetic private
values. Verify logs and public events omit them, no duplicate effect occurs
and an erased record cannot reappear from stale projections. See [OWASP
logging][ref6].

### SEC-08 · Relationships, queries, subscriptions and capacity

Bound per-request nesting, fan-out, bulk size and active watches per
identity and tenant. Shard allocation thresholds do not limit existing
workloads. Exhaust one tenant's allowance and verify another still makes
progress. Reject cross-store cascades when authorization and atomicity
cannot be preserved.

### SEC-09 · Billing, integrations and flags

Keep signature checks, account mapping, receipt deduplication and payment
authority independent of flags. Specify event freshness, stage-specific
secret rotation and replay windows. Replay across stages, reorder
cancellation and activation, then test a rollout override. No cross-account
grant, duplicate charge or reactivation should occur.

### SEC-10 · Generators, batteries, testing and native APIs

Treat third-party packages and custom server code as trusted executable
dependencies. Review generated permissions and deployment changes. Verify a
clean fixture can generate schemas without production credentials, browser
bundles contain no server bindings, and mock identities cannot activate
outside tests.


### SEC-11 — Incident response by default

Test detection, containment, evidence, notification and recovery together.
The [incident scenario](SPEC.md#sec-11--incident-response-by-default) covers
credential compromise during an alert outage. Also exercise false positives,
revocation failures and cross-tenant isolation. Keep detailed policy choices
open. Disconnect a provider feed and verify operators can see the gap
while local detection continues. See
[NIST SP 800-61r3](https://csrc.nist.gov/pubs/sp/800/61/r3/final).

## Verification boundary

Run these cases against the real entry points and supported adapters as
they become available. Record the stage, provider mode and observed result.
Track open decisions in TODO.md. Passing AEL checks alone cannot establish
runtime isolation.

[ref1]: https://cheatsheetseries.owasp.org/cheatsheets/Multi_Tenant_Security_Cheat_Sheet.html
[ref2]: https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html
[ref3]: https://cheatsheetseries.owasp.org/cheatsheets/Database_Security_Cheat_Sheet.html
[ref4]: https://cheatsheetseries.owasp.org/cheatsheets/WebSocket_Security_Cheat_Sheet.html
[ref5]:
  https://cheatsheetseries.owasp.org/cheatsheets/Cross-Site_Request_Forgery_Prevention_Cheat_Sheet.html
[ref6]: https://cheatsheetseries.owasp.org/cheatsheets/Logging_Cheat_Sheet.html
