# Security review of the ta-sdk design

Reviewed the working [spec](SPEC.md) through 05.18.3, the locked
[roadmap](TODO.md) entries and local AEL contracts, since removed. This is a design review.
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
**SEC-06.3.3.1 locked.** Test missing secret bindings and check output
and evidence for leaks. Rotate a test value in Secrets Store and verify
the bound Worker reads the change without redeployment. Separately verify
a deploy-time value changes only after updating the Worker binding.

**SEC-06.3.4 locked.** Test real local sessions, expiry and failed login.
Verify no automatic impersonation, no cached owner data after a switch
and no test identity endpoints in previews or production.

**SEC-06.4 locked.** Reject unauthorized grants, cross-workspace reads
and missing ownership mappings. Verify rotation cannot expand scope,
revocation takes effect and key material stays out of lists and logs.

**SEC-06.5 locked.** Test operator and customer grants independently.
Check that elevation rotates the session ID, leaves other sessions and
tenants unchanged, and expires even during background activity. Verify
denial after revocation across Admin, CLI and direct calls.

**SEC-06.6 locked.** Test generated and custom domains, changing local
ports, forged forwarding headers and preview isolation. Exercise direct
auth API wrappers with missing or null origins. Check that extra app
origins never implicitly authorize Admin. Validate hosts and protect
cookie-authenticated writes against CSRF. Verify that a foreign origin
cannot change local Admin state and that a workspace owner without operator
rights cannot invoke management operations. See [OWASP CSRF
prevention][ref5].

**SEC-06.7 locked.** Apply a stricter workspace policy to an ordinary
user. Verify stale proof, missing enrollment or revoked authority blocks
the action before any effect. Test direct requests and factor replacement
with a stolen session. Verify owner notifications contain no secrets.

### SEC-07 · Events, retries and compensation

**SEC-07.1 locked.** Compare internal reconstruction with the notifications
actually delivered. Test reference-only defaults, restricted business fields
and revocation between commit and delivery across tenant boundaries.

**SEC-07.2 locked.** Test safe public errors and restricted diagnostics.
Reconcile an ambiguous payment and retry after receipt expiry. Verify
one charge and check retention across audit, receipts, backups and analytics.

**SEC-07.2.1 locked.** Test the serialized response for each declaration
form. Keep private fields, internal tags and provider causes out of it.
Check that unauthorized callers cannot infer record status.

**SEC-07.2.2 locked.** Verify local writes and receipts roll back together.
Replay after a record changes and after access is revoked. Verify the
original authorized outcome, then denial. Interrupt provider dispatch
and verify reconciliation prevents a duplicate charge.

**SEC-07.2.3 locked.** Test each profile and override at expiry boundaries.
Verify cleanup preserves unresolved work and active evidence. Simulate
provider retry expiry before local receipt expiry and reject unsafe
resubmission. Verify failed cleanup is visible and safe to resume.

**SEC-07.2.4 locked.** Test nested secrets, free text, unknown fields
and a failed detector at the managed logger and exporter. Verify scoped
diagnostics expire, revoke promptly and never expose raw credentials.

**SEC-07.3 locked.** Revoke a user grant during a delay and verify no
fallback to service authority. Race duplicate deliveries after a timeout.
Test expired provider keys and unavailable reconciliation. Verify no
duplicate effect and no private values in logs or public events.

**SEC-07.4 locked.** Revoke compensation authority before resuming a
failed shipment. Verify no fallback, a visible blocked step and no
duplicate refund on authorized recovery. Replay stale projections and
restore an older backup after erasure. Verify no customer reappears
and no delayed email leaves. See [OWASP logging][ref6].

### SEC-08 · Relationships, queries, subscriptions and capacity

**SEC-08.1 locked.** Check nested and sibling loads together. Reject
over-budget plans before dispatch. Test actual bytes and deadlines across
batches, including expensive filters returning few rows. Verify callers
cannot raise server limits or learn private paths from a rejection.

**SEC-08.1.1 locked.** Test each profile at its ceilings and just above.
Verify anonymous reads and watches use Conservative, Admin defaults to
Balanced and unauthorized callers cannot select Extended. Verify nested
loads can exceed the total even when every individual limit passes.

**SEC-08.1.2 locked.** Compare serialized pages for five visible records
with and without a hidden sixth. Verify identical completeness metadata.
Reject cursors reused across parents, filters, tenants or revoked grants.

**SEC-08.2 locked.** Race a filtered write with newly matching rows.
Verify no write exceeds the checked scope. Test oversized partial requests,
atomic rollback across statements and restart after a committed import
batch. Confirm revoked imports stop and retries preserve original indices.

**SEC-08.2.1 locked.** Test each ceiling and one above it. Verify model
restrictions survive batching, partial mode and explicit all-record writes.
Include cascades in the budget and keep hidden counts out of failures.

**SEC-08.2.2 locked.** Test all import entry points against protected
field mappings, cross-tenant duplicate matches and unauthorized updates.
Check that resuming a job rechecks grants and that failure reports cannot
leak private rows. Repeat without Admin.

**SEC-08.2.2.1 locked.** Verify the files root and transfer entry points
enforce identical checks. Upload access alone cannot authorize an import,
and an import grant cannot authorize an export.

**SEC-08.3 locked.** Race two connections for the final actor slot.
Admit only one. Verify compatible consumers share work but count separately
for delivery. Test slow readers, disconnects, revocation and reconnects
across tenants. Confirm existing healthy watches survive rejected starts.

**SEC-08.3.1 locked.** Exercise each ceiling and one above it. Switch
from incremental to full refresh under load and verify the new cost is
accounted for. Stress identical subscriptions at different update rates.
Verify throttling preserves revocation and does not alter billing.

**SEC-08.4 locked.** Saturate one tenant across workers sharing a shard.
Verify another tenant makes progress, revocation remains available and
borrowing cannot exceed hard limits. Test bounded queues and verify a
rejected write leaves no changes even for an unlimited billing plan.

**SEC-08.4.1 locked.** Exhaust one actor's allowance within a workspace.
Switch branches, rotate credentials and delegate to another executor.
Verify no extra allowance appears. Check another workspace independently,
then exhaust a shared limit and verify enforcement across contexts.

**SEC-08.4.2 locked.** Test equal and configured weights under contention.
Verify borrowed slots return at safe boundaries, maintenance progresses
and client-supplied priorities cannot consume protected capacity.

**SEC-08.4.3 locked.** Compare named and inline limits with and without
billing. Verify unlimited quotas respect actor and infrastructure limits.
Downgrade during an import and check queued work, retained data and
continued access to authorized recovery.

**SEC-08.5 locked.** Verify atomic cascades reject incompatible stores
before mutation. Add a hidden dependent or legal hold after inspection.
Verify execution rejects the stale plan without leaking details. Interrupt
explicit erasure, retry and revoke authority. Check audit history, blocked
new links and pending status until all required work succeeds.

### SEC-09 · Billing, integrations and flags

**SEC-09 authority separation locked.** Compare inline and named requirements
for a paid export. Remove permission, entitlement or rollout eligibility
individually between admission and execution. Verify no export runs.
Repeat with unavailable payment evidence and exhausted capacity. A flag
override must never bypass any independent check.

**SEC-09.1 locked.** Run the same checks for built-in and custom adapters.
Reject altered bytes, invalid schemas and cross-stage fixtures before
dispatch. Verify missing credentials block deployment and execution.
Check redacted audit evidence and outstanding manual registration steps.

**SEC-09.1.1 locked.** Exercise overlap and single-key cutovers. Require
proof that the deployed replacement matched. Check expiry, cross-stage
isolation, cached revocation and incomplete provider revocation. Verify
redacted audit evidence and recovery of missed deliveries.

**SEC-09.1.2 locked.** Test expired and future signatures, fresh retries
of old events and unsigned header changes. Withhold provider confirmation
and verify elevated actions stay blocked when freshness is insufficient.

Keep signature checks, account mapping, receipt deduplication and payment
authority independent of flags. Replay across stages, reorder cancellation
and activation, then test a rollout override. No cross-account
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
Track open decisions in TODO.md. A design check alone cannot establish
runtime isolation.

[ref1]: https://cheatsheetseries.owasp.org/cheatsheets/Multi_Tenant_Security_Cheat_Sheet.html
[ref2]: https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html
[ref3]: https://cheatsheetseries.owasp.org/cheatsheets/Database_Security_Cheat_Sheet.html
[ref4]: https://cheatsheetseries.owasp.org/cheatsheets/WebSocket_Security_Cheat_Sheet.html
[ref5]:
  https://cheatsheetseries.owasp.org/cheatsheets/Cross-Site_Request_Forgery_Prevention_Cheat_Sheet.html
[ref6]: https://cheatsheetseries.owasp.org/cheatsheets/Logging_Cheat_Sheet.html
