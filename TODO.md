# @ta-sdk — Master TODO

This checklist tracks design decisions. See [SPEC.md](SPEC.md) for the current
contracts. A locked decision can still have open details or verification
work. The implementation plan at the end tracks delivery separately.

- `[x]` Design locked
- `[~]` Partially designed
- `[ ]` Pending
- `[?]` Proposed package or undecided boundary
- `[D]` Deferred decision or package

## 01. Foundation

- [x] Design APIs around convention over configuration for Alchemy

- [x] DECL-01 Object-first operation declarations
  - [x] DECL-02 Static and pure `set`, native Effect and generator `run`
  - [x] DECL-03 Check input and output inference, diagnostics and named references
    - [x] DECL-03.1 Direct mapping, model field lists and explicit input schemas
    - [x] DECL-03.2 Output declarations and result inference
    - [x] DECL-03.3 Named operation references
    - [x] DECL-03.4 Type errors and diagnostics
  - [x] DECL-04 Reconcile model, approval, job and workflow declarations
    - [x] DECL-04.1 Keep requires independent and gate approval on .use(approvable)
    - [x] DECL-04.2 Shared properties and restrictions by operation type

- [x] Route all infrastructure operations through Alchemy, including runtime provisioning
  - [ ] Verify missing bindings fail before any provider change

- [~] `@ta-sdk/core`
  - [x] Effect-native application composition
  - [x] Alchemy Domain execution foundation
  - [x] Package-based architecture
  - [x] optional() helper
  - [x] Explicitly select public operations. Keep other exports internal.
  - [ ] Decide registration syntax and package configuration
  - [x] Typed operation references (DECL-03.3)
  - [x] PKG-01.4 Core owns authorization primitives and enforcement.
    Capabilities supply rules and evidence under DECL-04.1 and SEC-09.
    - [~] Authorization rules (SEC-09)
    - [ ] Permission composition
    - [ ] Role composition
    - [~] Resource ownership (workspace and personal scopes)
    - [~] Field-level authorization (SEC-02)
    - [~] Contextual authorization (SEC-06.1)
    - [ ] Permission inspection
    - [ ] Custom authorization services
    - [ ] Verify a server-only action with a custom Effect Layer and no
      auth, tenancy or db packages. Deny missing evidence and revoked
      grants at execution, including after enqueueing.
  - [~] Error conventions (SEC-07.2.1)
  - [~] Request context (request-local actor and scope)
  - [ ] Middleware
  - [x] Compose services with native Effect Layers
  - [ ] Runtime bootstrap
  - [~] Package extension contracts (shared battery conventions)

- [~] `@ta-sdk/db`
  - [ ] Verify record ownership and field-level authorization through
    core requirements (PKG-01.4).
  - [x] 01 — Model
    - [x] Effect Schema compatibility
    - [x] Native type inference
    - [x] Schema composition
    - [x] Separate input and output schemas
    - [ ] Define how SDK models map to Alchemy Domain models
  - [x] 02 — Fields
    - [x] Immutable field constants
    - [x] Primitive field vocabulary
    - [x] Validation modifiers
    - [x] Optional, nullable and defaults
    - [x] Field access control
    - [x] Indexes and uniqueness
  - [x] 03 — Persistence
    - [x] Automatic system fields
    - [x] Configurable prefixed IDs
      - [ ] Choose the suffix algorithm and configuration syntax (03.2)
    - [x] Recoverable records. Built, for one record at a time.
    - [x] Active-record uniqueness. Built for single fields, not for composite keys.
    - [x] Referential integrity
    - [x] Auditable records
    - [x] Optimistic concurrency
  - [x] 04 — Relationships
    - [x] Inferred inverse relationships
    - [x] Typed foreign keys
    - [x] Relationship loading
    - [x] Many-to-many relationships
    - [x] Relationship filtering
    - [x] Text search in one field with `contains`. Built, without an index or ranking.
    - [x] Trees with `belongsTo(itself)`. Built, also filtering another model by a branch.
    - [x] Constrained loading
    - [x] Named aggregates. Built for the model's own fields.
      - [ ] Paths through a link, such as `sum('deals.amount')`, beside each record (04.7)
      - [ ] Group by a field
    - [x] Field selection
  - [~] 05 — Operations
    - [x] 05.1 Standard CRUD
    - [x] 05.2 Missing records
    - [x] 05.3 Optional results
    - [x] 05.4 Pagination and streaming
    - [x] 05.5 Bulk writes
    - [x] 05.6 Bulk failures
    - [x] 05.7 Bulk results
    - [x] 05.8 Idempotency
    - [x] 05.9 Named model actions called as instance methods
    - [x] 05.9.1 Inline actions, extracted definitions, maps and capabilities
    - [x] 05.9.2 Checked capability composition and conflict diagnostics
    - [x] 05.9.3 Typed behaviors, configurable factories and nested composition
    - [x] 05.9.4 Pass default behaviors directly and call them with arguments
    - [x] 05.10 Custom action inputs
    - [x] 05.11 Updated record by default or a custom action reply
    - [x] 05.12 Custom reply schemas with `output`
    - [x] 05.13 Standalone custom queries
    - [x] 05.14 Atomic decisions with explicit `Model.ref` participants
    - [x] 05.15 Automatic model events and explicit business events
    - [x] 05.15.1 Declare with `Model.event()` and emit on `.change()`
    - [x] 05.16 Explicit record and collection subscriptions with `.watch()`
    - [x] 05.16.1 Infer live query sources and supplement with `.dependsOn()`
    - [x] 05.16.2 Adaptive refresh with authorized snapshot recovery
    - [x] 05.16.3 Incremental delivery with snapshots through `.watch()`
    - [x] 05.16.4 Emit `null` for missing records and keep watching while authorized
    - [x] 05.16.5 Use native Effect Stream scopes for subscription cleanup
    - [x] 05.16.6 Keep only the latest authorized snapshot for slow consumers
  - [~] Database adapters
    - [x] Drizzle as SQL foundation
    - [x] 05.17 Select the database through a native Effect Layer in the Alchemy stack
    - [x] 05.17.1 Infer database capabilities and validate runtime support before writes
    - [x] 05.17.2 Export built-in adapters from dedicated `@ta-sdk/db` subpaths
    - [x] 05.17.3 Default to a compatible driver and allow a supported custom client
      - [x] 05.17.3.1 Infer adapters for unambiguous Alchemy resources.
        Preserve explicit Layers and custom clients (05.17.1–05.17.3).
        - [ ] Prototype resource bindings and compare capabilities and
          scoped reads with explicit Layers. Check D1 bundle isolation.
        - [ ] Reject ambiguity before provisioning or writing. Verify no
          duplicate pool or change to existing workspace assignments.
      - [x] 05.17.3.2 Prefer direct Alchemy resource imports in stack code
        and support explicit injection under 05.17.3.1.
        - [ ] Verify inert imports and isolated runtime bundles per provider.
          Reject missing bindings before provider changes and check rename
          diagnostics. Test injected resources without deployment.
    - [x] 05.17.4 Unify database placement through Effect
      - [x] 05.17.4.1 Associate models by TypeScript namespace or explicit list
      - [x] 05.17.4.2 Compose named databases with direct, sharded or isolated placement
      - [x] 05.17.4.3 Automatic allocation with persistent placement and optional Alchemy region metadata
        - [x] 05.17.4.3.1 Default to the eligible shard with the fewest workspaces
        - [x] 05.17.4.3.2 Apply typed per-shard maximums to new placements
        - [x] 05.17.4.3.3 Prefer declarative conditions and support typed
          allocation functions. Compose predicates with core all, any and not.
          - [ ] Verify equivalent eligibility under 05.17.4.3.1–2. Reject
            unknown keys and missing evidence, including under negation.
        - [x] 05.17.4.3.4 Intersect matching rules from 05.17.4.3.3.
          - [ ] Reverse two matches and expect identical candidates.
            Verify omission keeps permitted targets. Reject missing evidence,
            no match and disjoint rules without reservation or provisioning.
        - [ ] Verify regional metadata per provider and test missing or conflicting evidence
      - [x] 05.17.4.4 Preprovision by default, opt into shard expansion or workspace isolation
        - [x] 05.17.4.4.1 Support inline and reusable typed shard pools.
          Expand only with explicit authority under 05.17.4.3.4 and 05.17.4.4.
          - [ ] Verify equivalent pool forms, fixed Free and bounded Pro.
            Race two requests and retry after interruption. Expect one new
            eligible target and no routing until migrations and checks pass.
        - [D] 05.17.4.4.2 How do database and pool capacity rules combine?
          Under 05.17.4.3.2 and 05.17.4.4.1, test a repeated workspace
          limit and an omitted record limit in both pool forms.
        - [ ] Verify provider support, resource limits, retry safety and SQLite file isolation
      - [x] 05.17.4.5 Adapter-managed pooling and Effect scopes for SDK-owned resources
      - [x] 05.17.4.6 Resolve relationships automatically across databases with optional overrides
      - [x] 05.17.4.7 Verify atomic commits across targets or require an explicit workflow
      - [x] 05.17.4.8 Adaptive tenant migration and advisory-only rebalancing
        - [ ] Rehearse interrupted moves, stale writes and recovery after cutover
    - [ ] Cloudflare D1
    - [ ] PostgreSQL
      - [ ] Evaluate Kyber against the same watch tests as the fallback
    - [ ] SQLite
    - [ ] Adapter compatibility
  - [~] 05.18 Database lifecycle
    - [x] 05.18.1 Automatically derive inspectable Drizzle schemas per dialect
    - [x] 05.18.2 Local sync, inspectable drafts and explicit migration generation
      - [ ] Verify Drizzle Kit baselines, clean replay and Alchemy deployment isolation
    - [x] 05.18.3 Risk classification, explicit intent and optional phased migrations
    - [ ] Decide migration intent and phased workflow syntax (05.18.3)
    - [~] Data backfills (resume and reconcile concurrent writes)
    - [ ] Seeding
    - [~] Database portability (adapter checks and populated migrations)

- [~] `@ta-sdk/testing`
  - [x] Real isolated database strategy
  - [x] Native Effect testing direction
  - [ ] Test application setup
  - [ ] Model factories
  - [ ] Fixtures
  - [ ] Actor simulation
  - [ ] Workspace and branch simulation
  - [ ] Authorization assertions
  - [ ] Database assertions
  - [ ] Event assertions
  - [ ] Provider fakes
  - [ ] TestClock integration
  - [ ] Integration testing
  - [ ] Cross-adapter contract testing
  - [ ] End-to-end testing

## 02. Identity and access

- [~] `@ta-sdk/auth`
  - [x] Better Auth foundation
  - [ ] User model
  - [ ] Authentication providers
  - [x] Email and password: sign-up, log in, log out
  - [ ] OAuth
  - [ ] Magic links
  - [ ] Passkeys
  - [~] Multi-factor authentication (SEC-06.7 policy locked, recovery open)
  - [~] Session management (SEC-06.2). Built: 1 hour idle, 24 hours in all, log out.
    - [ ] Tell background calls from activity
  - [ ] Switch workspaces, and invite people
  - [ ] Limit tries across several processes
  - [ ] One first workspace when a sign-up fails halfway and two log ins then overlap.
    Do not reuse an old workspace: its owner may have been removed from it.
  - [ ] Email verification
  - [ ] Password recovery
  - [ ] Account linking
  - [x] ApiKey resource with explicit ownership (SEC-06.4)
  - [~] Service identities (SEC-06.1, SEC-06.4)
  - [x] Unified user and service actor through Effect (SEC-06.1)

- [~] `@ta-sdk/tenancy`
  - [x] Workspace ownership
  - [x] Personal ownership
  - [~] Model-defined child scopes. Built with `.access({ within })`, a tree of any depth.
  - [~] Branch isolation. Built for reading and changing, `@ta-sdk/auth` gives such a role, also from a page, and the pages offer it only what it may do. Unique values in each branch are open.
  - [x] Scoped role assignments
  - [x] Use core permission references for workspace grants (PKG-01.4)
  - [~] Memberships
  - [~] Invitations
  - [ ] Workspace lifecycle
  - [~] Workspace switching (discard stale results and detach old watches)
  - [~] Scoped context services (verified actor and workspace through Effect)
  - [~] Role assignment API. `Auth.addMember` and `Auth.removeMember` on the server, `ListMembers`, `AddMember` and `RemoveMember` for a page. Bringing somebody in from a page needs invitations.
  - [~] Permission resolution (current membership and scoped grants)
  - [~] Membership revocation (SEC-05)
  - [ ] Cross-scope operations
  - [ ] Tenant data portability
  - [ ] Tenant deletion

- [~] `@ta-sdk/approvals`
  - [x] APPROVAL-01 Action requirements and reusable policies, model
    shorthand and durable Effect requests
  - [x] APPROVAL-01.1 Approval vocabulary and domain boundaries
  - [x] APPROVAL-01.2 Business records and review lifecycles
  - [x] APPROVAL-01.3 Approval outcomes, execution and retries
    - [x] APPROVAL-01.3.1 Caller result during review and execution
      (DECL-03.2). Verify pending and completed calls with output disabled.
    - [~] APPROVAL-01.3.2 Compare operation results across jobs and
      workflows (01.3.1). Check a restart between approval and job dispatch.
  - [ ] APPROVAL-01.4 Shared safeguards and reviewer visibility
  - [ ] APPROVAL-02 Resolve a specific manager and scoped role reviewers
  - [ ] APPROVAL-03 Decide review order, rejection, changes and resubmission
  - [ ] APPROVAL-04 Shared inbox, custom interfaces and optional Admin integration

## 03. Commercial capabilities

- [~] `@ta-sdk/billing`
  - [~] Billing accounts
    - [x] BILL-01 Seller and payer relationship with billable model defaults
    - [ ] Define the explicit seller and payer relationship API (BILL-01)
    - [x] BILL-02 Beneficiaries and consumption attribution
  - [~] Financial adjustments
    - [x] BILL-03.1.2.2.1.2.3.2.3.1 Authorization, approval and amount limits
      - [x] BILL-03.1.2.2.1.2.3.2.3.1.1 Absolute, percentage and cumulative limits
        - [x] BILL-03.1.2.2.1.2.3.2.3.1.1.1 Calendar, rolling and billing-cycle windows
        - [x] BILL-03.1.2.2.1.2.3.2.3.1.1.2 Shared allowances and rollover
          - [x] BILL-03.1.2.2.1.2.3.2.3.1.1.2.1 Rollover caps, expiry and defaults
          - [x] BILL-03.1.2.2.1.2.3.2.3.1.1.2.2 Consumption order and grant allocation
          - [x] BILL-03.1.2.2.1.2.3.2.3.1.1.2.3 Plan changes and unused allowances
          - [x] BILL-03.1.2.2.1.2.3.2.3.1.1.2.4 Pool identity and ownership
      - [x] BILL-03.1.2.2.1.2.3.2.3.1.2 Approval thresholds and separation of duties
        - [x] BILL-03.1.2.2.1.2.3.2.3.1.2.1 Which organization supplies reviewers?
        - [ ] BILL-03.1.2.2.1.2.3.2.3.1.2.2 SDK safeguards, app defaults and customer overrides (deferred)
        - [ ] BILL-03.1.2.2.1.2.3.2.3.1.2.3 Refund inbox integration (see APPROVAL-04)
    - [ ] BILL-03.1.2.2.1.2.3.2.3.2 Credit, refund and correction allocation
  - [~] Plans and pricing
    - [x] BILL-03 Products, prices and plans
      - [x] BILL-03.1 Typed money, currency helpers and explicit minor units
        - [x] BILL-03.1.1 Numeric input, decimal strings and Effect arithmetic
        - [x] BILL-03.1.2 Exact accumulation and automatic rounding boundaries
          - [x] BILL-03.1.2.1 Rounding modes and automatic defaults
          - [x] BILL-03.1.2.2 Fractional remainders and carry-forward
            - [x] BILL-03.1.2.2.1 Minimum thresholds and deferred collection
              - [x] BILL-03.1.2.2.1.1 Early collection and spending thresholds
              - [x] BILL-03.1.2.2.1.2 Credit limits and outstanding exposure
                - [x] BILL-03.1.2.2.1.2.1 Grace periods and eligibility
                - [x] BILL-03.1.2.2.1.2.2 Progressive restrictions and recovery
                - [x] BILL-03.1.2.2.1.2.3 Payment retries and dunning
                  - [x] BILL-03.1.2.2.1.2.3.1 Reminder recipients, channels and defaults
                  - [x] BILL-03.1.2.2.1.2.3.2 Retry exhaustion and outstanding debt
                    - [x] BILL-03.1.2.2.1.2.3.2.1 Future billing during suspension
                    - [x] BILL-03.1.2.2.1.2.3.2.2 Reactivation and outstanding obligations
                    - [x] BILL-03.1.2.2.1.2.3.2.3 Write-offs, forgiveness and adjustments
            - [ ] BILL-03.1.2.2.2 Account closure and final settlement
          - [ ] BILL-03.1.2.3 Precision limits and arithmetic resource safeguards
        - [ ] BILL-03.1.3 Currency selection, exchange rates and conversion
        - [ ] BILL-03.1.4 Storage, serialization and provider interoperability
      - [ ] BILL-03.2 Custom intervals, billing anchors and calendar rules
      - [ ] BILL-03.3 Trial eligibility, conversion and expiration
      - [ ] BILL-03.4 Static and database-backed catalogs
        - [ ] Specify agent plan creation and updates, previews and conflict handling
      - [ ] BILL-03.5 Price versioning and grandfathering
      - [ ] BILL-03.6 Tiered, volume and negotiated pricing
  - [~] Subscriptions
  - [~] Checkout
  - [~] Customer portal
  - [~] Provider reconciliation
  - [x] PKG-01.2 Keep entitlements and metering in `@ta-sdk/billing`.
    Use root exports for common primitives and subpaths for specialist tools.
    Preserve BILL-01 independence and the usage identity rules in SPEC.md.
    - [ ] Verify root and subpath imports without a payment provider.
      Check a free grant and replay one usage event. Expect one entry,
      no charge and no access for a caller without permission.
  - [~] Entitlements (`@ta-sdk/billing/entitlements`)
    - [~] Feature entitlements (SEC-09)
    - [~] Plan-based restrictions (SEC-09)
    - [ ] Custom grants
    - [ ] Expiration
    - [~] Usage limits (SEC-08.4.3)
    - [ ] Entitlement inspection
  - [~] Usage metering (`@ta-sdk/billing/metering`)
    - [~] Usage events (stable identity and corrections)
    - [~] Consumption tracking (BILL-02)
    - [~] Quotas (atomic seat admission)
    - [~] Reservations (pending invitations)
    - [ ] Aggregation
    - [~] Meter reconciliation (provider acknowledgements and invoice quantities)
  - [~] Capacity limits
  - [ ] Trials
  - [~] Upgrades and downgrades (effective dates and reduced limits)
  - [~] Cancellation (scheduled cancellation and current access)
  - [~] Invoices (reconciliation against metered usage)
  - [ ] Payment methods
  - [~] Refunds (approval scope locked, allocation open)
  - [ ] Discounts and coupons
  - [ ] Tax handling
  - [~] Failed payment recovery (dunning and reactivation rules locked above)
  - [ ] Stripe adapter
  - [ ] Additional provider adapters

## 04. Background execution

- [x] PKG-01.6 Core exports `job` and `workflow`. Use
  `@ta-sdk/core/execution` for `queue` and `step` (EXEC-01, EXEC-02).
  - [ ] Build a CRUD app without execution drivers. Expect no queue
    resources. Declare a job without provisioning anything.
  - [ ] Verify missing bindings stop dispatch with a diagnostic naming
    the job and binding before any provider change.
  - [ ] Prototype optional adapters before deciding their packaging.

- [x] EXEC-01 Dispatch through jobs with a default queue and optional
  shared queues. Verify two jobs share a limit without caller changes.
- [~] EXEC-02 Map native Alchemy Domain and Effect capabilities to EXEC-01
  and APPROVAL-01.3.1. Verify restart after consent, durable dispatch
  and duplicate delivery before sharing operation contracts.
  - [x] EXEC-02.1 Effect visibility (DECL-02). Compare a direct handler
    and a generator with the same result, failure and service types.
  - [x] EXEC-02.2 Automatic checkpoints for supported operations and
    explicit inline or reusable steps. Verify recovery before dispatch.
  - [~] EXEC-02.3 Decide how to identify repeated calls to the same step
    across retries (05.8, SEC-07.3).
    Reorder recipients on replay and verify each intended delivery once.

- [ ] Job runtime and adapters
  - [~] Background jobs (EXEC-01, EXEC-02.1)
  - [x] Default and shared queue dispatch (EXEC-01)
  - [ ] Decide physical queue layout and provider mappings (EXEC-01)
  - [ ] Delayed execution
  - [ ] Scheduled jobs
  - [~] Retry policies (SEC-07.3)
  - [~] Idempotency (preserve delivery identity on retries)
  - [ ] Dead-letter handling
  - [~] Concurrency limits (shared queues under EXEC-01)
  - [ ] Job cancellation
  - [~] Tenant context propagation (recheck current access before delivery)
  - [ ] Job inspection

- [ ] Workflow runtime and adapters
  - [~] Durable workflows (EXEC-02.1, EXEC-02.2)
  - [~] Multi-step operations (EXEC-02.2)
  - [x] Automatic and explicit checkpoints (EXEC-02.2)
  - [ ] Durable timers
  - [ ] External signals
  - [~] Human approval steps (APPROVAL-01.3.1)
  - [~] Compensation (SEC-07.4)
  - [~] Workflow recovery (EXEC-02.2, EXEC-02.3)
  - [ ] Workflow versioning

- [ ] Evaluate native Domain events before adding SDK abstractions
  - [ ] Decide whether native Alchemy Domain is sufficient
  - [ ] Domain event subscriptions
  - [ ] Event handlers
  - [ ] Event delivery guarantees
  - [~] Event replay (SEC-07.4)
  - [ ] Event versioning
  - [ ] Transactional outbox

## 05. Communication and integrations

- [~] `@ta-sdk/notifications`
  - [x] PKG-01.5 One package with independent channel subpaths.
    Use the battery extension contract and SEC-07.3 delivery safeguards.
    - [ ] Build a mail-only app without React, inbox storage or other
      channel SDKs. Verify a missing provider blocks delivery.
    - [ ] Send an invoice reminder by email and push. Fail push and
      verify only push retries. Reconcile uncertain sends before retry.
    - [ ] Verify billing works without notifications installed.
  - [ ] Email channel (`@ta-sdk/notifications/mail`)
    - [ ] Email delivery
    - [ ] Templates
    - [ ] React Email integration
    - [ ] Attachments
    - [ ] Provider adapters
    - [ ] Delivery tracking
    - [ ] Bounce handling
    - [ ] Local mail preview
  - [ ] In-app notifications
  - [ ] SMS channel
  - [ ] Push notifications
  - [ ] WhatsApp channel
  - [ ] Notification preferences
  - [ ] Read and unread state
  - [ ] Scheduled notifications
  - [ ] Digests

- [~] `@ta-sdk/integrations`
  - [x] PKG-01.7 Group outbound webhooks and provider connections in one
    package. Keep inbound verification in core under SEC-09.1.
    - [ ] Exercise billing without integrations. Deliver a valid event
      twice and expect one committed change. Reject a tampered event.
    - [ ] Send a signed webhook without OAuth. Revoke access and verify
      retry and replay deliver nothing (SEC-07.3).
  - [~] Incoming webhooks (SEC-09.1)
  - [ ] Outgoing webhooks
  - [x] Provider-specific signature and freshness checks (SEC-09.1)
  - [ ] Delivery retries
  - [~] Idempotency (receipt checks under SEC-09.1.2, ordering open under SEC-09.3)
  - [ ] Delivery history
  - [~] Replay (authenticated delivery evidence under SEC-09.1.2)
  - [ ] OAuth connections
  - [ ] Credential management
  - [ ] Token refresh
  - [ ] External account mapping
  - [ ] Data synchronization
  - [ ] Provider adapters

## 06. Data and content

- [~] `@ta-sdk/files`
  - [x] One battery with root and transfer entry points (SEC-08.2.2.1)
  - [ ] File uploads
  - [ ] Signed URLs
  - [ ] Model attachments
  - [ ] Private and public files
  - [ ] Multipart uploads
  - [~] File validation (import safeguards under SEC-08.2.2)
  - [~] Tenant isolation (scoped file access)
  - [ ] Storage quotas
  - [ ] Cloudflare R2 adapter
  - [ ] S3-compatible adapter
  - [ ] Local filesystem adapter
  - [x] Optional battery with shared import execution (SEC-08.2.2)
  - [ ] CSV imports
  - [ ] Spreadsheet imports
  - [~] Field mapping (writable fields only)
  - [~] Schema validation (model rules)
  - [~] Duplicate detection (tenant-scoped matching)
  - [~] Background processing (durable imports under SEC-08.2)
  - [ ] Progress reporting
  - [~] Failure reports (access and retention)
  - [~] Data exports (separate export permission)

- [?] `@ta-sdk/search`
  - [ ] Searchable models
  - [ ] Full-text search
  - [ ] Index synchronization
  - [ ] Filtering
  - [ ] Ranking
  - [ ] Facets
  - [~] Authorization-aware results (recheck source access)
  - [ ] Vector search
  - [ ] Reindexing

- [?] `@ta-sdk/cache`
  - [ ] Typed cache keys
  - [ ] Expiration
  - [ ] Invalidation
  - [ ] Tenant-aware caching
  - [ ] Request memoization
  - [ ] Distributed caching
  - [ ] Native Effect Cache interoperability

## 07. Product capabilities

- [~] `@ta-sdk/flags`
  - [x] Use flags as the first battery, independent of permissions and entitlements
  - [~] Feature definitions
  - [~] Percentage rollouts
  - [~] Stable cohorts
  - [~] Workspace overrides
  - [ ] User targeting
  - [ ] Environment targeting
  - [ ] Kill switches
  - [ ] Experiments
  - [x] Explain the same decision in CLI and Admin without recording exposure
  - [x] Reject stale rollout edits and audit authorized changes
  - [ ] Choose the rollout state store

- [~] `@ta-sdk/analytics`
  - [~] Product events
  - [~] Consent enforcement
  - [ ] User identification
  - [ ] Workspace identification
  - [ ] Event schemas
  - [ ] Funnels
  - [ ] Retention
  - [ ] Provider adapters
  - [~] Privacy controls (collection, retention, deletion and access policies)

- [?] `@ta-sdk/settings`
  - [ ] Typed application settings
  - [ ] Workspace settings
  - [ ] Branch settings
  - [ ] User preferences
  - [ ] Default values
  - [ ] Override resolution
  - [ ] Settings history

- [?] `@ta-sdk/i18n`
  - [ ] Locale detection
  - [ ] Translation catalogs
  - [ ] Typed translation keys
  - [ ] Date and time formatting
  - [ ] Currency formatting
  - [ ] Time zones
  - [ ] Localized validation errors

## 08. AI and interoperability

**PKG-01.8 (deferred)** Revisit whether AI and agents share a package
when work on those capabilities resumes. Interop is independent of both.

- [D] `@ta-sdk/ai`
  - [ ] Model providers
  - [ ] Structured generation through Effect Schema
  - [ ] Streaming responses
  - [ ] Tool calling
  - [ ] Embeddings
  - [ ] Conversation history
  - [ ] Token usage
  - [ ] Cost tracking
  - [ ] Tenant budgets
  - [ ] Rate limits
  - [ ] Evaluation

- [D] `@ta-sdk/agents`
  - [ ] Agent definitions
  - [ ] Authorized application tools
  - [ ] Agent memory
  - [ ] Human approval
  - [ ] Durable execution
  - [ ] Agent tracing
  - [ ] Evaluation

- [~] `@ta-sdk/interop`
  - [x] PKG-01.8.1 Expose independent `@ta-sdk/interop/cli` and
    `@ta-sdk/interop/mcp` entry points for application operations.
  - [ ] Generate an app CLI that agents can use independently of an MCP
    server. Keep `ta` as the SDK CLI that runs the generator (PKG-01.3).
    Derive commands and tools from explicitly selected typed operations
    (DECL-03.3). Keep exposure explicit for each interface.
  - [ ] Verify an agent can discover a command with `--help`, inspect its
    input, and get structured results or errors with meaningful exit codes.
    Test the same operation through MCP. Deny revoked access on both paths
    and reject remote CLI calls that rely on a developer login (SEC-06.3.3).
  - [x] Prototype an MCP server without AI or agent packages or model
    credentials. Expose one typed operation and verify that revoking
    access blocks the next call before execution (PKG-01.4).
  - [~] MCP server (`mcp` over stdio; HTTP with per-request headers is not built)
  - [x] Operation-to-tool mapping (`expose`)
  - [ ] Resources
  - [ ] Authentication
  - [ ] Scoped permissions
  - [ ] Tool execution auditing
  - [ ] Native Alchemy Domain integration

## 09. Operations and security

Review the [security findings and proposed checks](SECURITY-REVIEW.md)
before implementing the affected contracts.

- [x] Require a security pass for every SDK design decision
- [x] SEC-01 Require explicit model placement with multiple logical databases
- [x] SEC-02 Derive query access from read grants and authorize derived results separately
  - [ ] Decide how apps declare narrower query restrictions
- [x] SEC-03 Isolate connection reuse by privilege and verify cleanup
- [x] SEC-04 Immutable execution plans, risk-based authorization and stricter app policies
- [x] SEC-05 Recheck authority, validate revisions, react to revocation and bound leases
  - [ ] Decide typed stream behavior after partial field loss and offline cache policy
- [~] SEC-06 Secure browser, CLI and service access to operator actions
  - [x] SEC-06.1 Unified identity and explicit delegation
  - [x] SEC-06.2 Better Auth profiles with context-aware session restrictions
    - [x] SEC-06.2.1 Balanced session timeouts by default, strict and extended profiles
    - [x] SEC-06.2.2 Identity database by default, optional dedicated store, cookie data cache off
    - [x] SEC-06.2.3 Session management with optional account-wide concurrency limits
      - [ ] Decide admission behavior at a configured limit
    - [x] SEC-06.2.4 Context-aware logout and revocation with stricter policy overrides
  - [x] SEC-06.3 On-demand CLI authentication by resource authority
    - [x] SEC-06.3.1 Provider-owned credentials, SDK events and provider feeds
    - [x] SEC-06.3.2 Application, stage and tenant selection with temporary scopes
    - [x] SEC-06.3.3 Authorize CLI operations without managing coding agents
    - [x] SEC-06.3.3.1 Native Alchemy providers and Cloudflare secret bindings
    - [x] SEC-06.3.4 Real app auth by default with a local test switcher
  - [x] SEC-06.4 Service actors and user or workspace-owned API keys
  - [x] SEC-06.5 Scoped operator access and temporary elevation
  - [x] SEC-06.6 Browser origins, host validation and CSRF
  - [x] SEC-06.7 MFA and sensitive operation reauthentication
    - [ ] Define secure MFA recovery procedures
- [~] SEC-07 Events, retries and compensation
  - [x] SEC-07.1 Event fields and disclosure to consumers
  - [x] SEC-07.2 Safe errors, receipts and retention defaults
    - [x] SEC-07.2.1 Error declaration and public disclosure
    - [x] SEC-07.2.2 Receipt contents and storage
    - [x] SEC-07.2.3 Balanced retention by default, overrides and retry safety
      - [ ] Decide where applications and batteries configure retention
    - [x] SEC-07.2.4 Sensitive data redaction and incident diagnostics
  - [x] SEC-07.3 Retry authorization and duplicate external effects
    - [ ] Decide retry counts, backoff, jitter and exhaustion behavior
  - [x] SEC-07.4 Compensation authority and erased data during replay
    - [ ] Verify Alchemy Domain replay support and choose erasure storage
- [x] SEC-08 Relationships, queries, subscriptions and capacity limits
  - [x] SEC-08.1 Automatic query limits, budgets and profile overrides
    - [x] SEC-08.1.1 Balanced query defaults and context-aware limits
    - [x] SEC-08.1.2 Relationship pagination and completeness
  - [x] SEC-08.2 Profile-based bulk limits, automatic batching and durable imports
    - [x] SEC-08.2.1 Context-aware write limits, model restrictions and cascades
    - [x] SEC-08.2.2 Optional import battery with Import.into as default
      - [x] SEC-08.2.2.1 One optional `@ta-sdk/files` battery
  - [x] SEC-08.3 Automatic watch sharing, hierarchical limits and workload budgets
    - [x] SEC-08.3.1 Balanced subscription capacity, weighted work and runtime protection
  - [x] SEC-08.4 Automatic hierarchical limits and fair tenant scheduling
    - [x] SEC-08.4.1 Contextual capacity ownership and global abuse safeguards
    - [x] SEC-08.4.2 Equal weights by default, workload priorities and bounded bursts
    - [x] SEC-08.4.3 Capacity configuration and billing boundaries
  - [x] SEC-08.5 Cross-store cascade safety
- [~] Billing, integration verification, replay and flag isolation
  - [x] SEC-09 Composable capabilities over declarative operation requirements
  - [x] SEC-09.1 Provider verification and webhook authentication
    - [x] SEC-09.1.1 Secret management, rotation and stage isolation
      - [ ] Decide rotation command names and unattended scheduling
    - [x] SEC-09.1.2 Verification freshness and provider-specific safeguards
  - [ ] SEC-09.2 Account mapping and tenant isolation
  - [ ] SEC-09.3 Replay protection, deduplication and event ordering
  - [ ] SEC-09.4 Subscription lifecycle and entitlement changes
  - [ ] SEC-09.5 Usage metering and duplicate charge prevention
  - [ ] SEC-09.6 Feature flag isolation and overrides
  - [ ] SEC-09.7 Third-party integrations and outbound delivery
  - [ ] SEC-09.8 Reconciliation, provider outages and recovery
- [ ] SEC-10 Generators, batteries, testing and native API boundaries
- [~] Incident response
  - [x] SEC-11 Require built-in incident handling across security-sensitive features
  - [ ] SEC-11.1 SDK and provider signals, coverage gaps and confirmation thresholds
  - [ ] SEC-11.2 Containment scope, approvals and partial failures
  - [ ] SEC-11.3 Evidence access, integrity, redaction and retention
  - [ ] SEC-11.4 Alert routing, deduplication and escalation
  - [ ] SEC-11.5 Recovery checks and incident drills

- [~] `@ta-sdk/backup`
  - [x] Optional backup and recovery independent of stage creation
  - [ ] Provider recovery capabilities and independent exports
  - [ ] Scheduling, retention and restore verification
  - [~] Cross-stage authorization and data sanitization (SEC-04)
  - [ ] Consistent recovery of shards and their placement directory

- [~] `@ta-sdk/admin`
  - [x] Include optional Admin by default and register installed battery panels
  - [~] Local administration
  - [~] Resource registration
  - [ ] Generated model CRUD
  - [ ] User management
  - [ ] Workspace management
  - [ ] Permissions management
  - [ ] Billing management
  - [ ] Job dashboard
  - [ ] Feature flag management
  - [~] Audit viewer (authorized management history)
  - [ ] Custom panels
  - [x] Keep deployed Admin routes disabled until operator access is configured
  - [ ] Choose the production Admin hosting model

- [?] `@ta-sdk/audit`
  - [x] Model-level .use(auditable) convention
  - [ ] Audit event storage
  - [ ] Actor attribution
  - [ ] Change history
  - [~] Sensitive field redaction (SEC-07.2.4)
  - [ ] Retention policies
  - [ ] Audit exports
  - [ ] Compliance reporting

- [x] PKG-01.10 Use native Effect telemetry with automatic SDK
  instrumentation and optional exporter Layers (SEC-07.2.4, SEC-11).
  - [ ] Trace a payment across a retry and webhook without an exporter.
    Verify redaction and preserve security evidence if export fails.
  - [ ] Confirm a failing exporter never repeats a payment and a default
    build loads no exporter dependencies.
  - [ ] Structured logging
  - [ ] Native Effect tracing
  - [ ] OpenTelemetry integration
  - [ ] Metrics
  - [ ] Error reporting
  - [~] Request correlation (operation, job and provider receipt IDs)
  - [ ] Health checks
  - [ ] Performance monitoring

- [?] `@ta-sdk/ratelimit`
  - [ ] Actor-based limits
  - [ ] Workspace-based limits
  - [ ] Operation-based limits
  - [ ] Distributed rate limiting
  - [ ] Abuse protection
  - [ ] Rate-limit inspection

## 10. Client and frontend

**PKG-01.9 (partly built)** `@ta-sdk/react` holds the behavior pages share, and reads
what a model has to show from `Api.outline`. The components are files in the app:
[examples/page](examples/page/README.md) has them, on Vite: lists, a board, a calendar,
charts, sums of a number field and workspace settings. Two examples use them: [examples/crm](examples/crm/README.md), and
[examples/organisation](examples/organisation/README.md) with settings that follow the level above. Restoring deleted records, saved views and settings for one
person are not built. The API has no operation to change a name or password, rename a workspace, invite people or switch workspace. Packages
for forms and UI stay deferred: keep their tasks below as backlog.
Server work and optional HTTP and OpenAPI support can proceed independently.

- [~] `@ta-sdk/interop/client`, not a package of its own
  - [x] Typed client, inferred from the API without generation
  - [ ] Authentication transport
  - [x] Query execution
  - [x] Action execution
  - [~] Live subscriptions (05.16)
  - [~] Reconnection (SEC-05)
  - [x] Error handling
  - [x] Request cancellation
  - [ ] Native Domain client interoperability

- [~] `@ta-sdk/react`
  - [x] Decide frontend architecture: shared behavior here, components in the app
  - [x] Query hooks (`useList`, for lists only)
  - [x] Action hooks (`useOperation`)
  - [D] Live queries
  - [D] Optimistic updates
  - [x] Cache invalidation: every list on the screen is read again after a change
  - [x] Authentication context (`useSession`)
  - [~] Workspace context: shown through `useSession`, not switched
  - [x] Permission checks, only to hide or disable
  - [x] Pages from the model (`readModels`, `useModels`): title, state, columns, forms, one-click actions and what they set
  - [x] Only what a person may do to one record, also for a role in one branch (`useOffered`)
  - [x] Forms for an action with its own Effect Schema input
  - [x] TanStack integration decision: none, the package has no query library

- [D] `@ta-sdk/forms`
  - [ ] Schema-derived forms
  - [ ] Client validation
  - [ ] Server validation
  - [ ] Field errors
  - [ ] Relationship selectors
  - [ ] File inputs

- [D] `@ta-sdk/ui`
  - [ ] Editable UI components
  - [ ] Data tables
  - [ ] Resource forms
  - [ ] Authentication screens
  - [ ] Workspace switcher
  - [ ] Billing screens
  - [ ] Permission-aware components
  - [ ] SaaS application layouts

## 11. Developer experience and infrastructure

- [~] Environments
  - [x] Use native Alchemy stages and stage-specific Effect Layers
  - [ ] Verify isolation of bindings, placements, jobs and external effects

- [~] `@ta-sdk/cli`
  - [x] PKG-01.3 Each capability owns its generators. The CLI discovers
    and runs them through the package extension contract (05.18.1–05.18.2).
    - [ ] CLI application scaffolding and battery-provided scaffolding
    - [ ] Database schema, relationship type and migration generation in db
    - [x] No generator for the typed client: its types are inferred
    - [ ] OpenAPI generation in the HTTP adapter
    - [ ] Documentation generation
    - [ ] Editor integration
    - [ ] Regenerate a server-only app twice without client or HTTP packages.
      Expect identical schemas, unchanged migration history and no client output.
    - [ ] Verify a third-party battery contributes a generator without
      modifying the CLI or requiring a manual registry.
  - [x] Share management operations and authorization with Admin and direct callers
  - [x] Preserve edits, data and one registration per contribution on reinstall
  - [ ] `ta new`
  - [ ] `ta add`
  - [ ] `ta dev`
  - [ ] `ta make`
  - [ ] `ta migrate`
  - [ ] `ta seed`
  - [ ] `ta test`
  - [ ] `ta inspect`
  - [ ] Implement `ta check` and `ta check --json` (DECL-03.4)
  - [ ] `ta verify`
  - [ ] `ta bench` (explicit runs only, Markdown report and JSON summary)
  - [ ] `ta tinker`
  - [ ] `ta deploy`
  - [ ] `ta update`
  - [ ] `ta remove`
  - [ ] `ta doctor`

- [D] PKG-01.1 Does Cloudflare need a separate `@ta-sdk/cloudflare` package?
  Keep Cloudflare as the first host. Alchemy owns infrastructure, stages
  and bindings. Each capability owns its runtime adapter, as in 05.17.2.
  Revisit when multiple adapters need the same Cloudflare runtime logic.
  - [ ] Verify a Worker using `@ta-sdk/db/d1` starts without
    `@ta-sdk/cloudflare`. Remove the D1 binding and expect validation to
    fail before any provider change.
  - [ ] Check R2, KV, Queues, Durable Objects and Workflows against the
    same boundary as their adapters are designed.

- [ ] Documentation
  - [ ] Getting started
  - [ ] Architecture
  - [ ] Package references
  - [ ] API references
  - [ ] Recipes
  - [ ] Migration guides
  - [ ] AI coding agent instructions
- [ ] Reference applications
  - [ ] Personal task manager
  - [x] Organisation (`pnpm organisation`: units in units, numbers for a whole branch, settings that follow the level above)
  - [~] Multitenant CRM (`pnpm crm`: log in, workspaces, and pages for deals, companies, people and tasks)
  - [ ] Subscription-based SaaS
  - [ ] Multi-branch inventory system

## Recommended implementation order

Start with the eight packages in phases 1 and 2. Decide on separate packages for
later capabilities as application requirements emerge.

- [ ] Phase 1 — Foundation
  - [ ] `@ta-sdk/core`
  - [ ] `@ta-sdk/db`
  - [ ] `@ta-sdk/testing`
  - [ ] `@ta-sdk/cli`
- [ ] Phase 2 — SaaS foundation
  - [ ] `@ta-sdk/auth`
  - [ ] `@ta-sdk/tenancy`
  - [ ] `@ta-sdk/billing`
  - [ ] `@ta-sdk/admin`
- [ ] Phase 3 — Application capabilities
  - [ ] `@ta-sdk/files`
  - [ ] `@ta-sdk/notifications`
  - [ ] `@ta-sdk/flags`
  - [ ] `@ta-sdk/analytics`
  - [ ] `@ta-sdk/audit`
- [ ] Phase 4 — Background execution
  - [ ] Jobs
  - [ ] Workflows
  - [ ] Verify native Domain event coverage (PKG-01.6)
  - [ ] Integrations and outbound webhooks (PKG-01.7)
  - [ ] Inbound webhook verification through core (SEC-09.1)
- [~] Phase 5 — Client experience (PKG-01.9)
  - [x] Typed client
  - [~] React
  - [D] Forms
  - [D] UI
- [ ] Phase 6 — Advanced capabilities
  - [D] AI (PKG-01.8)
  - [D] Agents (PKG-01.8)
  - [ ] Interop (generated application CLI and MCP server)
  - [ ] Search
  - [ ] Additional adapters
