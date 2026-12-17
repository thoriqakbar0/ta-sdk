# @ta-sdk — Master TODO

This checklist tracks design decisions. See [SPEC.md](SPEC.md) for the current
contracts. The implementation plan at the end tracks delivery separately.

- `[x]` Design locked
- `[~]` Partially designed
- `[ ]` Pending
- `[?]` Proposed package or undecided boundary

## 01. Foundation

- [x] Design APIs around convention over configuration for Alchemy

- [x] Route all infrastructure operations through Alchemy, including runtime provisioning
  - [ ] Verify missing bindings fail before any provider change

- [~] `@ta-sdk/core`
  - [x] Effect-native application composition
  - [x] Alchemy Domain execution foundation
  - [x] Package-based architecture
  - [x] optional() helper
  - [ ] API registration
  - [ ] Typed operation references
  - [ ] Public and internal operations
  - [ ] Authorization contracts
  - [ ] Error conventions
  - [ ] Request context
  - [ ] Middleware
  - [ ] Service composition
  - [ ] Runtime bootstrap
  - [ ] Package extension contracts

- [~] `@ta-sdk/db`
  - [x] 01 — Model
    - [x] Effect Schema compatibility
    - [x] Native type inference
    - [x] Schema composition
    - [x] Separate input and output schemas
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
    - [x] Recoverable records
    - [x] Active-record uniqueness
    - [x] Referential integrity
    - [x] Auditable records
    - [x] Optimistic concurrency
  - [x] 04 — Relationships
    - [x] Inferred inverse relationships
    - [x] Typed foreign keys
    - [x] Relationship loading
    - [x] Many-to-many relationships
    - [x] Relationship filtering
    - [x] Constrained loading
    - [x] Named aggregates
    - [x] Field selection
  - [~] 05 — Operations
    - [x] Standard CRUD
    - [x] Missing records
    - [x] Optional results
    - [x] Pagination and streaming
    - [x] Bulk writes
    - [x] Bulk failures
    - [x] Bulk results
    - [x] Idempotency
    - [x] Standalone model actions
    - [x] Custom action inputs
    - [x] 05.11 Updated record by default or a custom action reply
    - [x] 05.12 Custom reply schemas with `output()`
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
  - [ ] Database adapters
    - [x] Drizzle as SQL foundation
    - [x] 05.17 Select the database through a native Effect Layer in the Alchemy stack
    - [x] 05.17.1 Infer database capabilities and validate runtime support before writes
    - [x] 05.17.2 Export built-in adapters from dedicated `@ta-sdk/db` subpaths
    - [x] 05.17.3 Default to a compatible driver and allow a supported custom client
    - [x] 05.17.4 Unify database placement through Effect
      - [x] 05.17.4.1 Associate models by TypeScript namespace or explicit list
      - [x] 05.17.4.2 Compose named databases with direct, sharded or isolated placement
      - [x] 05.17.4.3 Automatic allocation with persistent placement and optional Alchemy region metadata
        - [x] 05.17.4.3.1 Default to the eligible shard with the fewest workspaces
        - [x] 05.17.4.3.2 Apply typed per-shard maximums to new placements
        - [ ] Verify regional metadata per provider and test missing or conflicting evidence
      - [x] 05.17.4.4 Preprovision by default, opt into shard expansion or workspace isolation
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
  - [~] Database lifecycle
    - [x] 05.18.1 Automatically derive inspectable Drizzle schemas per dialect
    - [x] 05.18.2 Local sync, inspectable drafts and explicit migration generation
      - [ ] Verify Drizzle Kit baselines, clean replay and Alchemy deployment isolation
    - [x] 05.18.3 Risk classification, explicit intent and optional phased migrations
    - [ ] Data backfills
    - [ ] Seeding
    - [ ] Database portability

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
  - [ ] Email and password
  - [ ] OAuth
  - [ ] Magic links
  - [ ] Passkeys
  - [ ] Multi-factor authentication
  - [~] Session management (SEC-06.2)
  - [ ] Email verification
  - [ ] Password recovery
  - [ ] Account linking
  - [ ] API keys
  - [ ] Service identities
  - [x] Unified user and service actor through Effect (SEC-06.1)

- [~] `@ta-sdk/tenancy`
  - [x] Workspace ownership
  - [x] Personal ownership
  - [x] Model-defined child scopes
  - [x] Branch isolation
  - [x] Scoped role assignments
  - [x] Typed permission references
  - [~] Memberships
  - [~] Invitations
  - [ ] Workspace lifecycle
  - [ ] Workspace switching
  - [ ] Scoped context services
  - [ ] Role assignment API
  - [ ] Permission resolution
  - [ ] Membership revocation
  - [ ] Cross-scope operations
  - [ ] Tenant data portability
  - [ ] Tenant deletion

- [?] `@ta-sdk/access`
  - [ ] Decide whether this belongs in core
  - [ ] Authorization rules
  - [ ] Permission composition
  - [ ] Role composition
  - [ ] Resource ownership
  - [ ] Field-level authorization
  - [ ] Contextual authorization
  - [ ] Permission inspection
  - [ ] Custom authorization services

## 03. Commercial capabilities

- [~] `@ta-sdk/billing`
  - [~] Billing accounts
  - [~] Plans and pricing
  - [~] Subscriptions
  - [~] Checkout
  - [~] Customer portal
  - [~] Provider reconciliation
  - [~] Usage metering
  - [~] Capacity limits
  - [ ] Trials
  - [ ] Upgrades and downgrades
  - [ ] Cancellation
  - [ ] Invoices
  - [ ] Payment methods
  - [ ] Refunds
  - [ ] Discounts and coupons
  - [ ] Tax handling
  - [ ] Failed payment recovery
  - [ ] Stripe adapter
  - [ ] Additional provider adapters

- [?] `@ta-sdk/entitlements`
  - [ ] Decide whether to keep inside billing
  - [ ] Feature entitlements
  - [ ] Plan-based restrictions
  - [ ] Custom grants
  - [ ] Expiration
  - [ ] Usage limits
  - [ ] Entitlement inspection

- [?] `@ta-sdk/metering`
  - [ ] Decide whether to keep inside billing
  - [ ] Usage events
  - [ ] Consumption tracking
  - [ ] Quotas
  - [ ] Reservations
  - [ ] Aggregation
  - [ ] Meter reconciliation

## 04. Background execution

- [?] `@ta-sdk/jobs`
  - [ ] Background jobs
  - [ ] Queue dispatch
  - [ ] Delayed execution
  - [ ] Scheduled jobs
  - [ ] Retry policies
  - [ ] Idempotency
  - [ ] Dead-letter handling
  - [ ] Concurrency limits
  - [ ] Job cancellation
  - [ ] Tenant context propagation
  - [ ] Job inspection

- [?] `@ta-sdk/workflows`
  - [ ] Durable workflows
  - [ ] Multi-step operations
  - [ ] Checkpoints
  - [ ] Durable timers
  - [ ] External signals
  - [ ] Human approval steps
  - [ ] Compensation
  - [ ] Workflow recovery
  - [ ] Workflow versioning

- [?] `@ta-sdk/events`
  - [ ] Decide whether native Alchemy Domain is sufficient
  - [ ] Domain event subscriptions
  - [ ] Event handlers
  - [ ] Event delivery guarantees
  - [ ] Event replay
  - [ ] Event versioning
  - [ ] Transactional outbox

## 05. Communication and integrations

- [?] `@ta-sdk/mail`
  - [ ] Email delivery
  - [ ] Templates
  - [ ] React Email integration
  - [ ] Attachments
  - [ ] Provider adapters
  - [ ] Delivery tracking
  - [ ] Bounce handling
  - [ ] Local mail preview

- [?] `@ta-sdk/notifications`
  - [ ] In-app notifications
  - [ ] Email channel
  - [ ] SMS channel
  - [ ] Push notifications
  - [ ] WhatsApp channel
  - [ ] Notification preferences
  - [ ] Read and unread state
  - [ ] Scheduled notifications
  - [ ] Digests

- [?] `@ta-sdk/webhooks`
  - [ ] Incoming webhooks
  - [ ] Outgoing webhooks
  - [ ] Signature verification
  - [ ] Delivery retries
  - [ ] Idempotency
  - [ ] Delivery history
  - [ ] Replay

- [?] `@ta-sdk/integrations`
  - [ ] OAuth connections
  - [ ] Credential management
  - [ ] Token refresh
  - [ ] External account mapping
  - [ ] Data synchronization
  - [ ] Provider adapters

## 06. Data and content

- [?] `@ta-sdk/storage`
  - [ ] File uploads
  - [ ] Signed URLs
  - [ ] Model attachments
  - [ ] Private and public files
  - [ ] Multipart uploads
  - [ ] File validation
  - [ ] Tenant isolation
  - [ ] Storage quotas
  - [ ] Cloudflare R2 adapter
  - [ ] S3-compatible adapter
  - [ ] Local filesystem adapter

- [?] `@ta-sdk/search`
  - [ ] Searchable models
  - [ ] Full-text search
  - [ ] Index synchronization
  - [ ] Filtering
  - [ ] Ranking
  - [ ] Facets
  - [ ] Authorization-aware results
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

- [?] `@ta-sdk/imports`
  - [ ] CSV imports
  - [ ] Spreadsheet imports
  - [ ] Field mapping
  - [ ] Schema validation
  - [ ] Duplicate detection
  - [ ] Background processing
  - [ ] Progress reporting
  - [ ] Failure reports
  - [ ] Data exports

## 07. Product capabilities

- [~] `@ta-sdk/flags`
  - [~] Feature definitions
  - [~] Percentage rollouts
  - [~] Stable cohorts
  - [~] Workspace overrides
  - [ ] User targeting
  - [ ] Environment targeting
  - [ ] Kill switches
  - [ ] Experiments
  - [ ] Decision inspection

- [~] `@ta-sdk/analytics`
  - [~] Product events
  - [~] Consent enforcement
  - [ ] User identification
  - [ ] Workspace identification
  - [ ] Event schemas
  - [ ] Funnels
  - [ ] Retention
  - [ ] Provider adapters
  - [ ] Privacy controls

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

## 08. AI

- [?] `@ta-sdk/ai`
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

- [?] `@ta-sdk/agents`
  - [ ] Agent definitions
  - [ ] Authorized application tools
  - [ ] Agent memory
  - [ ] Human approval
  - [ ] Durable execution
  - [ ] Agent tracing
  - [ ] Evaluation

- [?] `@ta-sdk/mcp`
  - [ ] MCP server generation
  - [ ] Operation-to-tool mapping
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
    - [ ] Choose Cloudflare secret binding defaults and runtime API
    - [ ] SEC-06.3.4 Local development authentication
  - [ ] SEC-06.4 Service identities and API keys
  - [ ] SEC-06.5 Admin access and privilege elevation
  - [ ] SEC-06.6 Browser origins, host validation and CSRF
  - [ ] SEC-06.7 MFA and sensitive operation reauthentication
- [~] SEC-11 Incident response
  - [x] Require built-in incident handling across security-sensitive features
  - [ ] SEC-11.1 SDK and provider signals, coverage gaps and confirmation thresholds
  - [ ] SEC-11.2 Containment scope, approvals and partial failures
  - [ ] SEC-11.3 Evidence access, integrity, redaction and retention
  - [ ] SEC-11.4 Alert routing, deduplication and escalation
  - [ ] SEC-11.5 Recovery checks and incident drills

- [~] `@ta-sdk/backup`
  - [x] Optional backup and recovery independent of stage creation
  - [ ] Provider recovery capabilities and independent exports
  - [ ] Scheduling, retention and restore verification
  - [ ] Cross-stage authorization and data sanitization
  - [ ] Consistent recovery of shards and their placement directory

- [~] `@ta-sdk/admin`
  - [~] Local administration
  - [~] Resource registration
  - [ ] Generated model CRUD
  - [ ] User management
  - [ ] Workspace management
  - [ ] Permissions management
  - [ ] Billing management
  - [ ] Job dashboard
  - [ ] Feature flag management
  - [ ] Audit viewer
  - [ ] Custom panels
  - [ ] Production access controls

- [?] `@ta-sdk/audit`
  - [x] Model-level .auditable() convention
  - [ ] Audit event storage
  - [ ] Actor attribution
  - [ ] Change history
  - [ ] Sensitive field redaction
  - [ ] Retention policies
  - [ ] Audit exports
  - [ ] Compliance reporting

- [?] `@ta-sdk/observability`
  - [ ] Structured logging
  - [ ] Native Effect tracing
  - [ ] OpenTelemetry integration
  - [ ] Metrics
  - [ ] Error reporting
  - [ ] Request correlation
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

- [?] `@ta-sdk/client`
  - [ ] Typed client generation
  - [ ] Authentication transport
  - [ ] Query execution
  - [ ] Action execution
  - [ ] Live subscriptions
  - [ ] Reconnection
  - [ ] Error handling
  - [ ] Request cancellation
  - [ ] Native Domain client interoperability

- [?] `@ta-sdk/react`
  - [ ] Decide frontend architecture
  - [ ] Query hooks
  - [ ] Action hooks
  - [ ] Live queries
  - [ ] Optimistic updates
  - [ ] Cache invalidation
  - [ ] Authentication context
  - [ ] Workspace context
  - [ ] Permission checks
  - [ ] TanStack integration decision

- [?] `@ta-sdk/forms`
  - [ ] Schema-derived forms
  - [ ] Client validation
  - [ ] Server validation
  - [ ] Field errors
  - [ ] Relationship selectors
  - [ ] File inputs

- [?] `@ta-sdk/ui`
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
  - [ ] `ta new`
  - [ ] `ta add`
  - [ ] `ta dev`
  - [ ] `ta make`
  - [ ] `ta migrate`
  - [ ] `ta seed`
  - [ ] `ta test`
  - [ ] `ta inspect`
  - [ ] `ta verify`
  - [ ] `ta tinker`
  - [ ] `ta deploy`
  - [ ] `ta update`
  - [ ] `ta remove`
  - [ ] `ta doctor`

- [?] `@ta-sdk/cloudflare`
  - [ ] Alchemy bindings
  - [ ] Workers
  - [ ] D1
  - [ ] R2
  - [ ] KV
  - [ ] Queues
  - [ ] Durable Objects
  - [ ] Workflows
  - [ ] Environment management

- [?] `@ta-sdk/codegen`
  - [ ] Decide whether this package owns the generator specified in 05.18.1
  - [ ] Typed client generation
  - [ ] Relationship type generation
  - [ ] Decide whether this package owns migration generation under 05.18.2
  - [ ] OpenAPI generation
  - [ ] Documentation generation
  - [ ] Editor integration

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
  - [ ] Multitenant CRM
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
  - [ ] `@ta-sdk/storage`
  - [ ] `@ta-sdk/notifications`
  - [ ] `@ta-sdk/flags`
  - [ ] `@ta-sdk/analytics`
  - [ ] `@ta-sdk/audit`
- [ ] Phase 4 — Background execution
  - [ ] Jobs
  - [ ] Workflows
  - [ ] Events
  - [ ] Integrations
  - [ ] Webhooks
- [ ] Phase 5 — Client experience
  - [ ] Typed client
  - [ ] React
  - [ ] Forms
  - [ ] UI
- [ ] Phase 6 — Advanced capabilities
  - [ ] AI
  - [ ] Agents
  - [ ] MCP
  - [ ] Search
  - [ ] Additional adapters
