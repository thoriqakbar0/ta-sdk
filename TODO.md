# @ta-sdk — Master TODO

This checklist tracks design decisions. See [SPEC.md](SPEC.md) for the current
contracts. The implementation plan at the end tracks delivery separately.

- `[x]` Design locked
- `[~]` Partially designed
- `[ ]` Pending
- `[?]` Proposed package or undecided boundary

## 01. Foundation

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
    - [ ] 05.15 Domain events
    - [ ] Live queries
  - [ ] Database adapters
    - [x] Drizzle as SQL foundation
    - [ ] Cloudflare D1
    - [ ] PostgreSQL
    - [ ] SQLite
    - [ ] Adapter compatibility
  - [ ] Database lifecycle
    - [ ] Schema generation
    - [ ] Migration generation
    - [ ] Migration safety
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
  - [ ] Session management
  - [ ] Email verification
  - [ ] Password recovery
  - [ ] Account linking
  - [ ] API keys
  - [ ] Service identities
  - [ ] CurrentUser Effect service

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
  - [ ] Drizzle schema generation
  - [ ] Typed client generation
  - [ ] Relationship type generation
  - [ ] Migration generation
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
