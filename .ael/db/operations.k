import ael
import ael.ref

ael.Decision("bulk_write_atomicity") {
    title = "05.6 Bulk write failures"
    statement = "Bulk writes are atomic unless the caller sets atomic to false."
    description = "Reject unsupported atomic requests before the first write."
    rationale = "Callers must know when a failed import can leave partial data."
    governs = [ref.component("db")]
}

ael.Decision("bulk_write_results") {
    title = "05.7 Bulk write results"
    statement = "Return counts, successful IDs and typed per-record failures."
    description = "Use input indices for failed creates and IDs for other writes."
    rationale = "Callers need to locate failed items across batch boundaries."
    governs = [ref.component("db")]
}

ael.Decision("write_idempotency") {
    title = "05.8 Idempotent write retries"
    statement = "Reuse a generated or caller-supplied key across write retries."
    description = "Reject payload changes and recheck access before replay."
    rationale = "A lost response after commit must not duplicate a write."
    governs = [ref.component("db"), ref.component("tenancy")]
}

ael.Decision("standalone_model_actions") {
    title = "05.9 Model actions and instance calls"
    statement = "Bind model actions to typed instance methods backed by Domain commands."
    description = "Use the same operation identity for instance calls and role references."
    rationale = "Keep the affected record visible at the call site."
    governs = [ref.component("db"), ref.component("core")]
}

ael.Decision("model_action_inputs") {
    title = "05.10 Action inputs"
    statement = "Use input schemas or model field lists, including direct set mapping."
    description = "Validate input before calling the handler with record and input."
    rationale = "One declaration drives command validation and type inference."
    governs = [ref.component("db"), ref.component("core")]
}

ael.Decision("model_action_results") {
    title = "05.11 Model action results"
    statement = "Return the authorized updated record or a validated custom reply."
    description = "Recheck access before replaying the original Domain reply."
    rationale = "Simple edits need a fresh revision. Other actions need a summary."
    governs = [ref.component("db"), ref.component("core")]
}

ael.Decision("action_reply_schema") {
    title = "05.12 Custom reply schemas"
    statement = "Declare custom replies with the output property."
    description = "Accept a field map or Effect Schema for validated replies."
    rationale = "Named output works with or without input."
    governs = [ref.component("db"), ref.component("core")]
}

ael.Decision("standalone_queries") {
    title = "05.13 Standalone custom queries"
    statement = "Use query() for named reads backed by Alchemy Domain queries."
    description = "Check the query grant and enforce scope on every model read."
    rationale = "A dashboard can read several models without a single owner."
    governs = [ref.component("core"), ref.component("db")]
}

ael.Decision("atomic_model_decisions") {
    title = "05.14 Atomic multi-record writes"
    statement = "Commit all participant changes in one Domain decision or none."
    description = "Resolve Model.ref participants and check grants and revisions."
    rationale = "Explicit references distinguish trusted reads from input data."
    governs = [ref.component("core"), ref.component("db"), ref.component("tenancy")]
}

ael.Decision("domain_event_convention") {
    title = "05.15 Model and business events"
    statement = "Generate model events and let apps declare typed business events."
    description = "Commit both atomically and apply each state transition once."
    rationale = "Consumers can recognize business intent without diffing records."
    governs = [ref.component("core"), ref.component("db")]
}

ael.Decision("event_disclosure") {
    title = "SEC-07.1 Event fields and disclosure"
    statement = "Default to references and authorize declared fields per consumer."
    description = "Keep reconstruction history separate from delivered events."
    rationale = "Rebuilding state needs data that recipients may not read."
    governs = [ref.component("core"), ref.component("db")]
}

ael.Decision("safe_errors_receipts") {
    title = "SEC-07.2 Safe errors, receipts and retention"
    statement = "Keep Effect failures private and provide safe disclosure defaults."
    description = "Redact diagnostics and preserve replay safety across retention."
    rationale = "A lost response must not leak private data or repeat a charge."
    governs = [ref.component("core"), ref.component("db")]
}

ael.Decision("error_disclosure") {
    title = "SEC-07.2.1 Declarative errors and public disclosure"
    statement = "Expose approved business codes and messages to authorized callers."
    description = "Keep typed fields private and default to a safe generic response."
    rationale = "Internal failure details can reveal protected business data."
    governs = [ref.component("core")]
}

ael.Decision("receipt_storage") {
    title = "SEC-07.2.2 Receipt contents and storage"
    statement = "Commit minimal reproducible receipts with local writes."
    description = "Reconcile external effects through durable workflows."
    rationale = "A changed record cannot reliably reproduce the original result."
    governs = [ref.component("core"), ref.component("db")]
}

ael.Decision("retention_profiles") {
    title = "SEC-07.2.3 Retention profiles and retry windows"
    statement = "Default to Balanced and validate category and operation overrides."
    description = "Separate result expiry from duplicate prevention and retry limits."
    rationale = "Cleanup must preserve safe replay and unresolved operations."
    governs = [ref.component("core"), ref.component("db")]
}

ael.Decision("incident_diagnostics") {
    title = "SEC-07.2.4 Sensitive data and incident diagnostics"
    statement = "Allow only approved metadata and time-bound diagnostic fields."
    description = "Filter before export and scan for secrets as a backup."
    rationale = "Detection can miss private business data."
    governs = [ref.component("core"), ref.component("admin"), ref.component("cli")]
}

ael.Decision("retry_authority") {
    title = "SEC-07.3 Retry authorization and duplicate external effects"
    statement = "Default to user authority and require explicit service ownership."
    description = "Recheck grants and reconcile uncertain effects before retry."
    rationale = "Retries must neither elevate access nor repeat an external effect."
    governs = [ref.component("core"), ref.component("db")]
}

ael.Decision("compensation_erasure") {
    title = "SEC-07.4 Compensation and erasure during replay"
    statement = "Run only declared compensation and preserve erasure on replay."
    description = "Recheck authority and deduplicate each recovery operation."
    rationale = "A refund must not recreate an erased customer."
    governs = [ref.component("core"), ref.component("db"), ref.component("backup")]
}

ael.Decision("query_budgets") {
    title = "SEC-08.1 Automatic query limits and profiles"
    statement = "Bound nested queries before dispatch and enforce runtime limits."
    description = "Apply defaults automatically and allow trusted profile overrides."
    rationale = "Per-parent limits alone permit excessive combined results."
    governs = [ref.component("core"), ref.component("db")]
}

ael.Decision("query_profiles") {
    title = "SEC-08.1.1 Context-aware query profiles"
    statement = "Default to Balanced and constrain public reads and live queries."
    description = "Reserve Extended for authorized reporting. Bound export batches."
    rationale = "Ordinary nested reads should fit without allowing unbounded work."
    governs = [ref.component("core"), ref.component("db")]
}

ael.Decision("relationship_pages") {
    title = "SEC-08.1.2 Relationship pagination and completeness"
    statement = "Return Page<T> for root pagination and loaded to-many relations."
    description = "Determine completeness per parent using only visible records."
    rationale = "A partial collection must be distinguishable from a complete one."
    governs = [ref.component("core"), ref.component("db")]
}

ael.Decision("bulk_write_limits") {
    title = "SEC-08.2 Bulk operation limits and durable imports"
    statement = "Apply write profiles and batch statements within atomic requests."
    description = "Use explicit durable imports for incremental commits."
    rationale = "Adapter limits must not silently change the commit boundary."
    governs = [ref.component("core"), ref.component("db")]
}

ael.Decision("bulk_write_profiles") {
    title = "SEC-08.2.1 Context-aware bulk write limits"
    statement = "Select write ceilings by context and allow stricter model limits."
    description = "Count cascades and enforce bytes and time across batches."
    rationale = "A small root write can trigger a large dependent workload."
    governs = [ref.component("core"), ref.component("db")]
}

ael.Decision("background_imports") {
    title = "SEC-08.2.2 Background import battery and API"
    statement = "Default to Import.into in an optional battery."
    description = "Share execution with typed model methods and reusable definitions."
    rationale = "Database models can remain independent of file processing."
    governs = [ref.component("batteries"), ref.component("db")]
}

ael.Decision("import_export_package") {
    title = "SEC-08.2.2.1 Files battery"
    statement = "Ship file handling, imports and exports in @ta-sdk/files."
    rationale = "One install supports shared file workflows and optional formats."
    governs = [ref.component("batteries")]
}

ael.Decision("fluent_event_emission") {
    title = "05.15.1 Fluent event emission"
    statement = "Declare events with Model.event and emit on a proposed change."
    description = "Stage events until the action or decision commits."
    rationale = "Each event names its owner through the same change chain."
    governs = [ref.component("db"), ref.component("core")]
}

ael.Decision("live_query_watches") {
    title = "05.16 Explicit live queries"
    statement = "Use watch for authorized record and collection snapshot streams."
    description = "Require a change source and recheck access on reconnect."
    rationale = "Callers can distinguish a live subscription from a finite read."
    governs = [ref.component("db"), ref.component("tenancy")]
}

ael.Decision("live_query_dependencies") {
    title = "05.16.1 Live query change sources"
    statement = "Infer dependencies and allow additional sources via dependsOn."
    description = "Always track access changes. Reject unreliable watches."
    rationale = "A related record can change a result without a root write."
    governs = [ref.component("db"), ref.component("tenancy")]
}

ael.Decision("adaptive_watch_refresh") {
    title = "05.16.2 Adaptive live query refresh"
    statement = "Choose refresh by query and verified adapter capabilities."
    description = "Rebuild an authorized snapshot after gaps in change history."
    rationale = "Each strategy must match a fresh authorized read."
    governs = [ref.component("db"), ref.component("tenancy")]
}

ael.Decision("live_query_delivery") {
    title = "05.16.3 Incremental delivery with watch snapshots"
    statement = "Send authorized result changes when possible. Emit snapshots."
    description = "Start with a snapshot. Recheck access and resync after gaps."
    rationale = "Reduce bandwidth without requiring callers to merge changes."
    governs = [ref.component("db"), ref.component("tenancy")]
}

ael.Decision("missing_watch_record") {
    title = "05.16.4 Missing records in live queries"
    statement = "Emit null for an absent record and keep watching while authorized."
    description = "On access revocation, clear the cached result and end the watch."
    rationale = "Creation and restoration should appear without resubscribing."
    governs = [ref.component("db"), ref.component("tenancy")]
}

ael.Decision("watch_lifecycle") {
    title = "05.16.5 Subscription lifecycle"
    statement = "Bind each watch subscription to its native Effect Stream scope."
    description = "Release it on completion, failure or interruption."
    rationale = "Effect consumers already own the lifetime of their streams."
    governs = [ref.component("db")]
}

ael.Decision("watch_backpressure") {
    title = "05.16.6 Slow consumers"
    statement = "Keep only the latest pending authorized snapshot per consumer."
    description = "Preserve required changes. Clear pending data on revocation."
    rationale = "Bound the queue while keeping slow consumers up to date."
    governs = [ref.component("db"), ref.component("tenancy")]
}

ael.Decision("watch_admission") {
    title = "SEC-08.3 Active watches and subscription limits"
    statement = "Share compatible watches and enforce layered counts and work budgets."
    description = "Count each consumer and preserve its own scope and backpressure."
    rationale = "Sharing query work does not eliminate delivery costs."
    governs = [ref.component("db"), ref.component("tenancy")]
}

ael.Decision("watch_capacity") {
    title = "SEC-08.3.1 Subscription counts and workload"
    statement = "Default to Balanced watch capacity and weight actual refresh work."
    description = "Monitor runtime pressure separately from admission estimates."
    rationale = "Equal watch counts can hide very different database workloads."
    governs = [ref.component("db"), ref.component("tenancy")]
}

ael.Decision("tenant_capacity_isolation") {
    title = "SEC-08.4 Per-identity and tenant capacity isolation"
    statement = "Default to hierarchical limits and fair scheduling across tenants."
    description = "Lend spare capacity within ceilings and protect security work."
    rationale = "One tenant's imports must not block unrelated requests."
    governs = [ref.component("core"), ref.component("db"), ref.component("tenancy")]
}

ael.Decision("capacity_ownership") {
    title = "SEC-08.4.1 Resource scope and ownership"
    statement = "Scope actor allowances by workspace and enforce global safeguards."
    description = "Branches and credentials cannot multiply capacity."
    rationale = "Delegated work must respect both actor and executor limits."
    governs = [ref.component("core"), ref.component("db"), ref.component("tenancy")]
}

ael.Decision("fair_scheduling") {
    title = "SEC-08.4.2 Fair scheduling, priorities and bursts"
    statement = "Default to equal weights and allow trusted scheduling policies."
    description = "Bound bursts, protect security work and prevent starvation."
    rationale = "Busy tenants must yield spare slots without breaking atomic work."
    governs = [ref.component("core"), ref.component("db"), ref.component("tenancy")]
}

ael.Decision("capacity_policies") {
    title = "SEC-08.4.3 Capacity configuration and billing boundaries"
    statement = "Use Balanced defaults with inline or reusable named policies."
    description = "Plans may supply policies. Enforce all operational ceilings."
    rationale = "Capacity isolation must hold without billing and on unlimited plans."
    governs = [ref.component("core"), ref.component("db"), ref.component("batteries")]
}

ael.Decision("cross_store_cascades") {
    title = "SEC-08.5 Cross-store cascade safety"
    statement = "Validate cascades automatically and require one atomic commit."
    description = "Offer scoped inspection and explicit resumable erasure workflows."
    rationale = "A placement change must never silently allow partial deletion."
    governs = [ref.component("core"), ref.component("db"), ref.component("tenancy")]
}

ael.Decision("database_adapter_selection") {
    title = "05.17 Database adapter selection"
    statement = "Provide the database through a native Effect Layer in the Alchemy stack."
    description = "Keep portable models, queries, actions and watches unchanged."
    rationale = "Use the same composition mechanism for deployments and tests."
    governs = [ref.component("db")]
}

ael.Decision("database_capabilities") {
    title = "05.17.1 Database capabilities"
    statement = "Infer Effect requirements and validate driver support at runtime."
    description = "Fail with a typed error before writing if support is missing."
    rationale = "Static checks catch known mismatches. Runtime checks cover dynamic drivers."
    governs = [ref.component("db")]
}

ael.Decision("database_adapter_packaging") {
    title = "05.17.2 Adapter packaging"
    statement = "Export built-in adapters from @ta-sdk/db subpaths."
    description = "Isolate drivers by entry point. Keep the root driver-free."
    rationale = "One package makes adapters easy to find and version together."
    governs = [ref.component("db")]
}

ael.Decision("database_driver_selection") {
    title = "05.17.3 Driver selection"
    statement = "Use a compatible default driver unless given a supported client."
    description = "Skip default client creation when the app supplies a client."
    rationale = "Keep setup simple while allowing custom pools and runtimes."
    governs = [ref.component("db")]
}

ael.Decision("database_adapter_inference") {
    title = "05.17.3.1 Database adapter inference"
    statement = "Infer an adapter only for a recognized, unambiguous Alchemy resource."
    rationale = "Avoid repeated wiring while preserving driver isolation and overrides."
    description = """
    Derive runtime bindings through Alchemy. Preserve explicit Effect Layers
    and supported custom clients. Show the selection source. Reject ambiguity
    or incompatibility before provisioning or writing. Never guess from names.
    """
    governs = [ref.component("db"), ref.component("cli")]
}

ael.Decision("database_resource_wiring") {
    title = "05.17.3.2 Database resource wiring"
    statement = "Prefer direct resource imports in stacks and support explicit injection."
    rationale = "Trace resources through TypeScript while keeping tests independent."
    description = """
    Apply 05.17.3.1 to both paths. Importing a declaration provisions nothing.
    Keep management clients and deployment credentials out of runtime bundles.
    Use injection for dynamic stacks or when safe imports remain unverified.
    """
    governs = [ref.component("db"), ref.component("cli")]
}

ael.Decision("database_placement") {
    title = "05.17.4 Unified database placement"
    statement = "Resolve logical databases through one Effect service contract."
    description = "Use trusted placement and verified scope. Keep access checks intact."
    rationale = "Shared shards and dedicated databases can serve the same model code."
    governs = [ref.component("db"), ref.component("tenancy")]
}

ael.Decision("database_model_association") {
    title = "05.17.4.1 Model association"
    statement = "Accept a TypeScript namespace or model list per logical database."
    description = "Check complete and unique placement before generation and startup."
    rationale = "Keep placement in the stack and preserve native Effect Layers."
    governs = [ref.component("db")]
}

ael.Decision("explicit_model_placement") {
    title = "SEC-01 Model placement"
    statement = "Require one explicit assignment per model across named databases."
    description = "Infer placement only when there is one logical database."
    rationale = "An omitted model must never silently route to a default target."
    governs = [ref.component("db"), ref.component("cli")]
}

ael.Decision("composable_database_placement") {
    title = "05.17.4.2 Composable placement"
    statement = "Pair models with a direct Layer, shard or isolate in Database.named."
    description = "Keep model association separate from the placement strategy."
    rationale = "Changing placement leaves model assignments intact."
    governs = [ref.component("db"), ref.component("tenancy")]
}

ael.Decision("shard_allocation") {
    title = "05.17.4.3 Shard allocation"
    statement = "Allocate an eligible shard once and resolve the saved placement."
    description = "Allow custom rules and verified Alchemy region metadata."
    rationale = "New shards and caller locations must not redirect existing data."
    governs = [ref.component("db"), ref.component("tenancy")]
}

ael.Decision("least_assigned_shard") {
    title = "05.17.4.3.1 Default allocation"
    statement = "Choose the eligible shard with the fewest assigned workspaces."
    description = "Count each workspace once, including pending reservations."
    rationale = "Balance placements using the directory without provider metrics."
    governs = [ref.component("db"), ref.component("tenancy")]
}

ael.Decision("shard_capacity") {
    title = "05.17.4.3.2 Shard capacity"
    statement = "Filter new placements by typed workspace and model count limits."
    description = "Apply maximums before ranking. Preserve existing placements."
    rationale = "A shard with few workspaces may already hold many records."
    governs = [ref.component("db"), ref.component("tenancy")]
}

ael.Decision("shard_allocation_conditions") {
    title = "05.17.4.3.3 Composable allocation rules"
    statement = "Prefer declarative when rules and accept typed allocation functions."
    rationale = "Share placement logic across plans without coupling storage to billing."
    description = """
    Compose conditions and typed predicates with all, any and not from core.
    Negation cannot turn unavailable evidence into a match. Validate shard keys.
    Enforce placement, residency and capacity constraints for both forms.
    Keep saved assignments until explicit migration.
    """
    governs = [ref.component("core"), ref.component("db"), ref.component("tenancy")]
}

ael.Decision("shard_rule_intersection") {
    title = "05.17.4.3.4 Overlapping allocation rules"
    statement = "Intersect all matching shard sets before capacity selection."
    rationale = "Reordering rules must never broaden eligible placement."
    description = """
    Omitted rules allow all permitted targets. Reject missing evidence,
    no match or disjoint sets before reservation or provisioning.
    Apply mandatory residency independently. Only capacity exhaustion of
    an eligible pool can trigger expansion. Preserve existing placements.
    """
    governs = [ref.component("db"), ref.component("tenancy")]
}

ael.Decision("dynamic_database_provisioning") {
    title = "05.17.4.4 Dynamic provisioning"
    statement = "Require explicit opt-in and an Alchemy binding for runtime creation."
    description = "Bound creation, retry safely and activate only ready databases."
    rationale = "Apps control the cost of shard expansion and workspace isolation."
    governs = [ref.component("db"), ref.component("tenancy")]
}

ael.Decision("shard_pools") {
    title = "05.17.4.4.1 Shard pools"
    statement = "Support inline named shard pools and reusable typed pool references."
    rationale = "A pool can gain eligible shards without rewriting allocation rules."
    description = """
    A plain shard map is one fixed pool by default. Expansion requires
    explicit authority, an Alchemy binding and a resource ceiling. Enforce
    all matching conditions and residency. Coordinate retries and activate
    only migrated, ready targets. Preserve existing workspace assignments.
    """
    governs = [ref.component("db"), ref.component("tenancy")]
}

ael.Decision("database_connection_lifecycle") {
    title = "05.17.4.5 Pooling and ownership"
    statement = "Delegate pooling to adapters and scope SDK resources with Effect."
    description = "Release leases. Leave supplied clients and bindings open."
    rationale = "Drivers can reuse connections within each runtime's limits."
    governs = [ref.component("db")]
}

ael.Decision("cross_database_relationships") {
    title = "05.17.4.6 Cross-database relationships"
    statement = "Resolve relationships automatically and allow explicit overrides."
    description = "Batch authorized reads and reject plans that change semantics."
    rationale = "Moving related models should preserve their declarations."
    governs = [ref.component("db"), ref.component("tenancy")]
}

ael.Decision("cross_database_transactions") {
    title = "05.17.4.7 Cross-database transactions"
    statement = "Verify atomic support for all participants before writing."
    description = "Require explicit workflows and app-defined compensation."
    rationale = "A workflow can expose intermediate states that a decision forbids."
    governs = [ref.component("db"), ref.component("core")]
}

ael.Decision("tenant_migration") {
    title = "05.17.4.8 Tenant migration and rebalancing"
    statement = "Recommend moves freely. Require explicit authorization to move."
    description = "Plan a verified online or offline move and honor requested modes."
    rationale = "Shard pressure alone must never redirect an existing workspace."
    governs = [ref.component("db"), ref.component("tenancy")]
}

ael.Decision("drizzle_schema_generation") {
    title = "05.18.1 Schema generation"
    statement = "Automatically derive inspectable Drizzle schemas per dialect."
    description = "Keep migration history separate from disposable schema output."
    rationale = "Models remain authoritative while native tools can inspect the schema."
    governs = [ref.component("db"), ref.component("cli")]
}

ael.Decision("migration_generation") {
    title = "05.18.2 Migration generation"
    statement = "Sync eligible local changes and explicitly finalize SQL drafts."
    description = "Diff against finalized snapshots. Deploy reviewed history only."
    rationale = "Local experiments must not hide changes or rewrite migrations."
    governs = [ref.component("db"), ref.component("cli")]
}

ael.Decision("migration_safety") {
    title = "05.18.3 Migration safety"
    statement = "Classify target risks and require explicit intent for ambiguity."
    description = "Support phased migrations. Require approval for destructive steps."
    rationale = "Preserve data and availability while old and new versions coexist."
    governs = [ref.component("db"), ref.component("cli")]
}

ael.Decision("field_query_privacy") {
    title = "SEC-02 Field privacy"
    statement = "Bound generic queries by current field read access and app rules."
    description = "Authorize derived disclosure through explicit business operations."
    rationale = "Filters and counts can expose values omitted from the response."
    governs = [ref.component("core"), ref.component("db"), ref.component("tenancy")]
}

ael.Decision("connection_isolation") {
    title = "SEC-03 Connection isolation"
    statement = "Keep identity request-local and separate pools by security boundary."
    description = "Verify cleanup before reuse. Discard unsafe connections."
    rationale = "A borrowed connection must never transfer a prior caller's grants."
    governs = [ref.component("db"), ref.component("tenancy")]
}

ael.Decision("revocation_and_stale_data") {
    title = "SEC-05 Revocation and stale data"
    statement = "Check current authority and revisions before protected delivery."
    description = "Invalidate affected data reactively. Leases only bound reuse."
    rationale = "Permissions can change while a response or retry is pending."
    governs = [ref.component("core"), ref.component("db"), ref.component("tenancy")]
}
