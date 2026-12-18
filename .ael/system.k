# SPEC.md defines product behavior. This file maps components and API boundaries.
# db/ holds operation decisions and database testing requirements.
# batteries/ holds feature-specific state, operations and invariants.
# management/ holds shared Admin and CLI rules.
import ael
import ael.ref

ael.Component("core") {
    title = "SDK core"
    statement = "Core exposes explicitly registered operations through typed references and keeps server implementations and secrets out of browser bundles."
    forbids = [
        ael.Forbid(ref.component("batteries")) { reason = "Apps choose capabilities independently of core." }
        ael.Forbid(ref.component("db")) { reason = "Native Alchemy Domain models can run without a database." }
    ]
}

ael.Component("db") {
    title = "Portable records"
    statement = "Scoped queries and actions enforce owner access and expose only fields that the model explicitly permits."
    description = "Resolve identity on the server. Apply the same scope to relationships, uniqueness checks and background work."
}

ael.Component("react") {
    title = "React bindings"
    statement = "React pages invoke public query and action references and use each query's declared freshness strategy."
}

ael.Component("batteries") {
    title = "Optional SaaS capabilities"
    statement = "Each battery supplies reusable server operations while editable application rules determine who can invoke them."
    forbids = [
        ael.Forbid(ref.component("admin")) { reason = "Removing Admin must leave customer operations available." }
        ael.Forbid(ref.component("react")) { reason = "Headless apps use the same server capabilities." }
    ]
}

ael.Component("backup") {
    parent = ref.component("batteries")
    title = "Backup and recovery"
    statement = "Coordinate optional backup and recovery across stage resources."
}

ael.Decision("incident_response") {
    title = "SEC-11 Incident response by default"
    statement = "Build incident handling into security-sensitive features."
    description = "Plan for detection, containment, evidence and verified recovery."
    rationale = "Protection must work without optional panels or analytics."
    governs = [
        ref.component("core"), ref.component("db"), ref.component("batteries"),
        ref.component("cli"), ref.component("admin"), ref.component("react")
    ]
}

ael.Decision("native_observability") {
    title = "PKG-01.10 Observability through Effect"
    statement = "Instrument SDK operations automatically with native Effect telemetry."
    rationale = "Apps need safe local diagnostics without installing an exporter."
    description = """
    Configure optional exporters through Effect Layers. Filter before export
    under SEC-07.2.4. Preserve audit and security evidence independently.
    Never retry a business operation because telemetry delivery failed.
    """
    governs = [ref.component("core"), ref.component("batteries")]
}

ael.Decision("security_by_default") {
    title = "Mandatory security criterion"
    statement = "Reject designs that cannot enforce authorization before execution."
    description = "Require explicit authority for disclosure, privilege and effects."
    rationale = "Other design benefits cannot offset unauthorized access."
    governs = [
        ref.component("core"), ref.component("db"), ref.component("batteries"),
        ref.component("cli"), ref.component("admin"), ref.component("react")
    ]
}

ael.Decision("authorization_ownership") {
    title = "PKG-01.4 Authorization ownership"
    statement = "Core composes and enforces requirements. Capabilities supply rules."
    rationale = "Server-only actions need the same checks without optional packages."
    description = """
    Core owns permissions, roles and the authorization service contract.
    Apps grant access. Use Effect Layers to supply evidence and apply SEC-09
    to direct and queued execution. Deny missing or revoked authority.
    """
    governs = [
        ref.component("core"), ref.component("db"),
        ref.component("tenancy"), ref.component("batteries")
    ]
}

ael.Decision("alchemy_conventions") {
    title = "Convention over configuration for Alchemy"
    statement = "Derive safe wiring and execution from declared business intent."
    description = "Keep native Alchemy and Effect APIs available for advanced use."
    rationale = "Common operations should be clear at the call site."
    governs = [
        ref.component("core"), ref.component("db"), ref.component("batteries"),
        ref.component("cli"), ref.component("admin"), ref.component("react")
    ]
}

ael.Decision("alchemy_infrastructure") {
    title = "Infrastructure through Alchemy"
    statement = "Use Alchemy for all infrastructure changes at deploy time and runtime."
    description = "Reject missing capabilities without a direct provider fallback."
    rationale = "One infrastructure owner keeps stages and resources traceable."
    governs = [
        ref.component("core"), ref.component("db"), ref.component("batteries"),
        ref.component("cli"), ref.component("admin"), ref.component("react")
    ]
}

ael.Decision("cloudflare_adapters") {
    title = "PKG-01.1 Cloudflare adapters stay with their capabilities"
    statement = "Defer @ta-sdk/cloudflare. Keep runtime adapters in their capability packages."
    rationale = "Alchemy owns infrastructure. Revisit when adapters share runtime logic."
    description = """
    Cloudflare remains the first host. A Worker using @ta-sdk/db/d1 must run
    without a provider package and reject missing bindings before provider changes.
    """
    governs = [
        ref.component("core"), ref.component("db"),
        ref.component("batteries"), ref.component("cli")
    ]
}

ael.Decision("native_secrets") {
    title = "SEC-06.3.3.1 Native Alchemy secrets"
    statement = "Use native Alchemy providers and Cloudflare secret bindings."
    description = "Separate deploy-time values from live Secrets Store reads."
    rationale = "One configuration path keeps secret sources traceable."
    governs = [ref.component("core"), ref.component("cli")]
}

ael.Decision("integration_webhooks") {
    title = "PKG-01.7 Integrations and webhooks"
    statement = "Group outbound webhooks and provider connections in @ta-sdk/integrations."
    rationale = "Share delivery history and replay checks without requiring OAuth."
    description = """
    Use independent subpaths. Keep SEC-09.1 verification in core so billing
    can receive events without integrations. Scope outbound receipts and
    replay authority to the account. Recheck access under SEC-07.3.
    """
    governs = [ref.component("core"), ref.component("batteries")]
}

ael.Decision("webhook_verification") {
    title = "SEC-09.1 Provider verification and webhook authentication"
    statement = "Verify every registered webhook before typed handler dispatch."
    description = "Share adapter checks and derive stage bindings through Alchemy."
    rationale = "Custom integrations need the same safeguards as built-in billing."
    governs = [ref.component("core"), ref.component("batteries"), ref.component("cli")]
}

ael.Decision("webhook_secret_rotation") {
    title = "SEC-09.1.1 Webhook secrets and rotation"
    statement = "Isolate stage and endpoint keys. Automate overlap when supported."
    description = "Verify the replacement on deployment. Deny compromised keys now."
    rationale = "A successful delivery may still rely on the retiring key."
    governs = [ref.component("core"), ref.component("batteries"), ref.component("cli")]
}

ael.Decision("webhook_freshness") {
    title = "SEC-09.1.2 Webhook freshness and provider safeguards"
    statement = "Apply provider defaults and strengthen checks by capability and risk."
    description = "Confirm sensitive changes when delivery freshness is uncertain."
    rationale = "A fresh retry can carry an old event. A signature alone can recur."
    governs = [ref.component("core"), ref.component("batteries"), ref.component("cli")]
}

ael.Decision("billing_exports") {
    title = "PKG-01.2 Billing exports"
    statement = "Ship entitlements and metering together in @ta-sdk/billing."
    rationale = "One version keeps related APIs compatible and easy to discover."
    description = """
    Export common primitives at the root and specialized operations from
    @ta-sdk/billing/entitlements and @ta-sdk/billing/metering. Imports never
    initialize providers. Allow free grants and usage without collection.
    Keep permissions and rollout checks independent of entitlements.
    """
    governs = [ref.component("batteries")]
}

ael.Decision("billing_account_relationship") {
    title = "BILL-01 Billing accounts and billable models"
    statement = "Each billing account relates one seller to one payer."
    description = """
    .use(billable) declares payer eligibility. Default the seller to the
    application and the payer and beneficiary to the billable instance.
    Require explicit authorized selection when ambiguous. Eligibility alone
    grants no authority and triggers neither usage recording nor charges.
    Keep pricing, metering, entitlements and collection independent.
    """
    rationale = "An agency can buy upstream and sell downstream in separate accounts."
    governs = [ref.component("batteries")]
}

ael.Decision("billing_attribution") {
    title = "BILL-02 Beneficiaries and consumption attribution"
    statement = "Inherit billing only through declared and authorized scopes."
    description = """
    Require explicit cross-workspace sponsorship. Grant no tenant data access.
    Reject ambiguous payers. Enforce every budget under concurrent spending.
    Revocation stops new sponsorship use and preserves historical attribution.
    """
    rationale = "Shared spending must preserve payer limits and tenant isolation."
    governs = [ref.component("batteries"), ref.component("tenancy")]
}

ael.Decision("billing_catalog") {
    title = "BILL-03 Products, prices and plans"
    statement = "Default to plans for SaaS and support standalone products."
    description = """
    Derive one catalog from inline terms or reusable products, prices,
    meters and plans. Support custom intervals and trials. Preserve
    commercial identity when extracting declarations.
    """
    rationale = "Simple plans and metered products share the same pricing concepts."
    governs = [ref.component("batteries")]
}

ael.Decision("billing_money") {
    title = "BILL-03.1 Money and currency helpers"
    statement = "Pair exact amounts with currencies and expose typed helpers."
    description = """
    Accept fractional decimal strings and explicit minor units. Preserve
    precision through storage and arithmetic. Require explicit currency
    conversion and round only at declared commercial boundaries.
    """
    rationale = "Usage charges can be smaller than one currency minor unit."
    governs = [ref.component("batteries")]
}

ael.Decision("billing_money_inputs") {
    title = "BILL-03.1.1 Money inputs and Effect arithmetic"
    statement = "Accept safe integers, bigint, decimal strings and Effect BigDecimal."
    description = """
    Validate monetary inputs with Effect Schema. Require integer minor units.
    Preserve bigint precision and use BigDecimal for exact decimal arithmetic.
    """
    rationale = "Decimal conversion cannot restore precision lost in a number."
    governs = [ref.component("batteries")]
}

ael.Decision("billing_accumulation") {
    title = "BILL-03.1.2 Exact accumulation and rounding boundaries"
    statement = "Accumulate exact rates and derive rounding boundaries by operation."
    description = """
    Keep exact ratios where division would round. Record adjustments and
    preserve original terms. Reject unsupported precision before effects.
    """
    rationale = "Splitting linear usage across requests must preserve the total."
    governs = [ref.component("batteries")]
}

ael.Decision("billing_rounding_modes") {
    title = "BILL-03.1.2.1 Rounding modes and automatic defaults"
    statement = "Use native Effect modes by operation with a half-even fallback."
    description = """
    Allow constrained overrides. Preserve policy, scale and adjustment for
    replay. Cover reservation exposure and refund against settlement evidence.
    """
    rationale = "An invoice, a reservation and a refund have different constraints."
    governs = [ref.component("batteries")]
}

ael.Decision("billing_remainders") {
    title = "BILL-03.1.2.2 Fractional remainders and carry-forward"
    statement = "Carry signed remainders automatically for eligible metered usage."
    description = """
    Keep prepaid balances exact. Isolate parties, currencies and terms.
    Finalize invoices and remainders atomically once per settlement.
    Allow explicit final adjustments without also carrying the difference.
    """
    rationale = "Carry must preserve both unbilled usage and customer credits."
    governs = [ref.component("batteries")]
}

ael.Decision("billing_collection_minimums") {
    title = "BILL-03.1.2.2.1 Minimum thresholds and deferred collection"
    statement = "Collect on schedule and enforce provider minimums automatically."
    description = """
    Allow bounded deferral under agreed terms. Deadlines may override a
    preferred minimum only. Preserve unpaid amounts and reconcile uncertain
    attempts before retrying.
    """
    rationale = "A payment constraint must never change what the customer owes."
    governs = [ref.component("batteries")]
}

ael.Decision("billing_early_collection") {
    title = "BILL-03.1.2.2.1.1 Early collection and spending thresholds"
    statement = "Default to scheduled collection. Allow opt-in early thresholds."
    description = """
    Coordinate fixed, progressive and scheduled triggers automatically.
    Claim obligations once. Count pending payments toward exposure.
    Advance thresholds only after confirmed eligible payments.
    """
    rationale = "Concurrent triggers must never collect the same obligation twice."
    governs = [ref.component("batteries")]
}

ael.Decision("billing_credit_limits") {
    title = "BILL-03.1.2.2.1.2 Credit limits and outstanding exposure"
    statement = "Count pending debt once and enforce exposure limits during grace."
    description = """
    Require explicit grace. Allow duration shorthand, progressive restrictions
    and bounded allowances. Restrict expired paid access by default. Preserve
    recovery access and require confirmed recovery before restoring benefits.
    """
    rationale = "Continuing service after a failure must not extend credit implicitly."
    governs = [ref.component("batteries")]
}

ael.Decision("billing_grace_eligibility") {
    title = "BILL-03.1.2.2.1.2.1 Grace periods and eligibility"
    statement = "Default configured grace to confirmed failures of paid renewals."
    description = """
    Allow custom eligibility. Grant once per unpaid obligation. Anchor renewal
    grace to paid coverage expiry. Enforce deadlines at execution. Authorize
    and audit bounded extensions without increasing spending authority.
    """
    rationale = "Provider retries and delivery delays must not extend access."
    governs = [ref.component("batteries")]
}

ael.Decision("billing_access_recovery") {
    title = "BILL-03.1.2.2.1.2.2 Progressive restrictions and recovery"
    statement = "Preserve eligible access during simple grace, then restrict it."
    description = """
    Allow staged and custom profiles that only narrow existing authority.
    Recompute access after verified recovery. Preserve independent suspensions
    and skip missed external effects by default.
    """
    rationale = "Payment recovery must never restore revoked privileges."
    governs = [ref.component("batteries")]
}

ael.Decision("billing_dunning") {
    title = "BILL-03.1.2.2.1.2.3 Payment retries and dunning"
    statement = "Prefer verified provider recovery and allow explicit SDK schedules."
    description = """
    Coordinate reusable policies with one retry owner per obligation and
    one sender per reminder and channel. Recheck eligibility, reconcile
    uncertain effects and stop recovery after verified payment.
    """
    rationale = "Overlapping recovery schedules can duplicate charges and messages."
    governs = [ref.component("batteries")]
}

ael.Decision("billing_reminder_delivery") {
    title = "BILL-03.1.2.2.1.2.3.1 Reminder recipients and channels"
    statement = "Use scoped contacts and billing permissions for reminder delivery."
    description = """
    Support channel and escalation policies. Require independent authority
    for owner fallback. Recheck recipients at delivery and isolate retries
    by reminder, recipient and channel.
    """
    rationale = "Receiving a reminder must never grant billing management rights."
    governs = [ref.component("batteries")]
}

ael.Decision("billing_retry_exhaustion") {
    title = "BILL-03.1.2.2.1.2.3.2 Retry exhaustion and outstanding debt"
    statement = "Default to suspension after exhaustion, paid coverage and grace."
    description = """
    Reconcile uncertain outcomes. Stop retries until authorized recovery.
    Allow staged recovery and explicit cancellation. Preserve balances,
    outstanding obligations, evidence and access to payment remediation.
    """
    rationale = "Exhausting retries changes collection status without settling debt."
    governs = [ref.component("batteries")]
}

ael.Decision("billing_during_suspension") {
    title = "BILL-03.1.2.2.1.2.3.2.1 Future billing during suspension"
    statement = "Pause recurring charges for suspended services by default."
    description = """
    Support explicitly agreed plan and component exceptions. Preserve prior
    obligations, credits and remainders. Reconcile provider schedules and
    keep collection authority and infrastructure changes independent.
    """
    rationale = "Resource costs alone cannot establish customer payment obligations."
    governs = [ref.component("batteries")]
}

ael.Decision("billing_reactivation") {
    title = "BILL-03.1.2.2.1.2.3.2.2 Reactivation and outstanding obligations"
    statement = "Resolve blocking debt by default and restore eligible coverage."
    description = """
    Support approved arrangements and review. Recompute current access on
    verified recovery. Preserve agreed terms and require authority for new
    coverage. Explain costs before commitment and deduplicate renewals.
    """
    rationale = "Paying for expired coverage cannot authorize a new purchase."
    governs = [ref.component("batteries")]
}

ael.Decision("billing_adjustments") {
    title = "BILL-03.1.2.2.1.2.3.2.3 Financial adjustments"
    statement = "Expose explicit operations over one typed adjustment domain."
    description = """
    Apply distinct permissions, reasons and SEC-04 approvals. Preserve
    original records, claim amounts atomically and reconcile provider
    effects. Keep write-offs distinct from forgiveness.
    """
    rationale = "A balance change alone cannot explain its financial consequences."
    governs = [ref.component("batteries")]
}

ael.Decision("billing_adjustment_limits") {
    title = "BILL-03.1.2.2.1.2.3.2.3.1 Adjustment authorization and limits"
    statement = "Apply the same effective limits to inline and reusable policies."
    description = """
    Default to inline configuration. Check remaining eligibility, pending
    claims and scoped limits. Revalidate SEC-04 approvals before execution.
    Explicit remainder exceptions apply only to the app partial minimum.
    """
    rationale = "Approval cannot override hard ceilings or authorize excess refunds."
    governs = [ref.component("batteries")]
}

ael.Decision("billing_allowances") {
    title = "BILL-03.1.2.2.1.2.3.2.3.1.1 Adjustment ceilings and allowances"
    statement = "Combine per-request limits, record totals and scoped allowances."
    description = """
    Calculate exact percentages from the immutable eligible base. Claim all
    applicable allowances atomically. Reuse rules with separate counters
    by default. Count pending and completed claims once per scope.
    """
    rationale = "Splitting requests cannot bypass cumulative ceilings."
    governs = [ref.component("batteries")]
}

ael.Decision("billing_allowance_windows") {
    title = "BILL-03.1.2.2.1.2.3.2.3.1.1.1 Allowance windows"
    statement = "Default to calendar windows and support rolling and cycle limits."
    description = """
    Resolve time zones from trusted policies and scopes with UTC fallback.
    Enforce every window atomically at execution. Preserve claim identity
    and apply time zone changes prospectively.
    """
    rationale = "Device settings and delayed jobs cannot reset financial authority."
    governs = [ref.component("batteries")]
}

ael.Decision("billing_shared_allowances") {
    title = "BILL-03.1.2.2.1.2.3.2.3.1.1.2 Shared allowances"
    statement = "Default to independent counters. Share only through scoped pools."
    rationale = "Sharing a policy must not silently combine spending authority."
    governs = [ref.component("batteries")]
}

ael.Decision("billing_allowance_rollover") {
    title = "BILL-03.1.2.2.1.2.3.2.3.1.1.2 Allowance rollover"
    statement = "Require opt-in rollover for eligible unused recurring grants."
    description = """
    Support shorthand and explicit caps and expiry. Exclude pending claims.
    Preserve grant history and apply each transition once. Never roll over
    operational authority, security limits or credit ceilings.
    """
    rationale = "Unused benefits and financial authority have different lifecycles."
    governs = [ref.component("batteries")]
}

ael.Decision("billing_rollover_defaults") {
    title = "BILL-03.1.2.2.1.2.3.2.3.1.1.2.1 Rollover caps and expiry"
    statement = "When enabled, default to one grant carried for one refill period."
    description = """
    Cap all live rollover together, excluding the current regular grant.
    Support inline and reusable rules with fixed or percentage caps and
    custom expiry. Unlimited rollover requires explicit selection.
    """
    rationale = "Derive predictable limits from the existing grant schedule."
    governs = [ref.component("batteries")]
}

ael.Decision("billing_grant_allocation") {
    title = "BILL-03.1.2.2.1.2.3.2.3.1.1.2.2 Consumption order and grant allocation"
    statement = "Filter for eligibility first and default to earliest expiry."
    description = """
    Rank non-expiring grants last. Break ties by age then stable ID.
    Support FIFO, inline source priorities and reusable policies.
    Reserve atomically and retain grant splits for retries and corrections.
    Previews reserve nothing. Require separate authorization for overages.
    """
    rationale = "Reduce expired benefits while preserving auditable allocation."
    governs = [ref.component("batteries")]
}

ael.Decision("billing_allowance_transitions") {
    title = "BILL-03.1.2.2.1.2.3.2.3.1.1.2.3 Plan changes and unused allowances"
    statement = "Prorate increases and defer reductions to the next replenishment."
    description = """
    Resolve allowance, plan, application and SDK defaults in that order.
    Support reusable rules, replacement against usage and preservation.
    Keep purchased balances, rollover terms and reservation attribution.
    Reconcile verified adjustments once, separately from price proration.
    """
    rationale = "Preserve earned benefits and prevent duplicate grants."
    governs = [ref.component("batteries")]
}

ael.Decision("billing_pool_ownership") {
    title = "BILL-03.1.2.2.1.2.3.2.3.1.1.2.4 Pool identity and ownership"
    statement = "Default to account ownership and support independent scoped pools."
    description = """
    Require explicit sharing and verified spending authority. Limits cap
    usage without reserving funds. Budgets reserve parent capacity for a
    child. Enforce constraints atomically while debiting the balance once.
    """
    rationale = "Protect child budgets without duplicating account capacity."
    governs = [ref.component("batteries")]
}

ael.Decision("billing_adjustment_approvals") {
    title = "BILL-03.1.2.2.1.2.3.2.3.1.2 Approval thresholds and separation of duties"
    statement = "Use approveAbove for one independent reviewer under SEC-04."
    description = """
    Support scoped roles, progressive tiers and reusable policies.
    Count pending and completed claims once per original record.
    Require distinct authorized reviewers and reject self-approval.
    Preserve hard denials and recheck the approved plan before execution.
    """
    rationale = "Prevent split requests and delegated identities bypassing review."
    governs = [ref.component("batteries")]
}

ael.Decision("billing_approval_scope") {
    title = "BILL-03.1.2.2.1.2.3.2.3.1.2.1 Refund approval scope"
    statement = "Derive refund reviewers from the verified seller and transaction."
    description = """
    Use current scoped approval grants. Support authorized explicit owner,
    scope and role selection. Never widen authority or fall back to a parent
    or platform when ownership is ambiguous or reviewers are unavailable.
    """
    rationale = "Reuse one approval rule across sellers without leaking requests."
    governs = [ref.component("batteries")]
}

ael.Decision("approval_action_policies") {
    title = "APPROVAL-01 Action requirements and reusable policies"
    statement = "Attach approval policies to actions in @ta-sdk/approvals."
    description = """
    Model review requires .use(approvable). Advanced Effect requests resume
    durably. Share review state, scope checks, audit and retry behavior.
    Revalidate before applying the approved operation once. Keep Billing
    and Admin optional.
    """
    rationale = "Each action can declare its own rule without custom review tables."
    governs = [ref.component("batteries")]
}

ael.Decision("approval_vocabulary") {
    title = "APPROVAL-01.1 Approval vocabulary and boundaries"
    statement = "Model consent with policy, request, requirement and decision."
    description = """
    Derive the outcome from requirements and individual decisions.
    Reference existing identities, business records and actions.
    Keep execution outside review. Leave storage layout open.
    """
    rationale = "One response can satisfy a requirement while review stays open."
    governs = [ref.component("batteries")]
}

ael.Decision("model_action_calls") {
    title = "05.9 Model action calls"
    statement = "Call record actions as typed instance methods."
    description = """
    The receiver supplies the record. Preserve named action references
    for roles and explicit API registration. See 05.9.1 for binding.
    """
    rationale = "Make the affected record apparent at the point of use."
    governs = [ref.component("db")]
}

ael.Decision("operation_declarations") {
    title = "DECL-01 Object-first operation declarations"
    statement = "Use a single options object as the canonical declaration."
    description = """
    Keep behavior and applicable rules together across actions, queries,
    decisions, jobs and workflows. Preserve typed instance calls and
    explicit client registration. Decide handler and binding forms separately.
    """
    rationale = "Adding requirements should preserve callers and local readability."
    governs = [ref.component("core"), ref.component("db")]
}

ael.Decision("model_action_binding") {
    title = "05.9.1 Model behavior and composition"
    statement = "Bind inline actions by default and support reusable capabilities."
    description = """
    Bind named actions as typed methods. Support extracted definitions,
    shared maps and first-class .use() capabilities. Reject visible conflicts
    and incompatible types. Preserve explicit permissions and API selection.
    """
    rationale = "Extract shared behavior without changing record callers."
    governs = [ref.component("db")]
}

ael.Decision("operation_handlers") {
    title = "DECL-02 Static, pure and Effect handlers"
    statement = "Choose exactly one of set and run for a declared operation."
    description = """
    Record mutations accept static or pure computed patches through set.
    Use run for native Effect functions and generator methods across
    operations. Preserve typed errors, service needs and execution checks.
    Defer direct async handlers.
    """
    rationale = "Keep simple updates concise and effectful work visible."
    governs = [ref.component("core"), ref.component("db")]
}

ael.Decision("operation_inputs") {
    title = "DECL-03.1 Input declarations and inference"
    statement = "Infer direct model updates from selected fields in set."
    description = """
    Accept model field lists under input for transformations. Support
    inline maps, reusable declarations and native Effect Schema. Reject
    unexpected keys and revalidate patches without expanding permissions.
    """
    rationale = "Reuse field constraints and avoid redundant mapping code."
    governs = [ref.component("core"), ref.component("db")]
}

ael.Decision("operation_outputs") {
    title = "DECL-03.2 Output declarations and result inference"
    statement = "Default record mutations to the authorized updated record."
    description = """
    Allow field selection, custom schemas and output false for void.
    Preserve access checks, approval state and typed failures. Require
    explicit schemas for exposed or durable results when safe runtime
    validation cannot be derived.
    """
    rationale = "Reuse the model contract and declare only result differences."
    governs = [ref.component("core"), ref.component("db")]
}

ael.Decision("operation_references") {
    title = "DECL-03.3 Named operation references"
    statement = "Derive typed operation references directly on the model."
    description = """
    Preserve operation identity and types through TypeScript aliases.
    Standalone operations serve as their own references. Reject collisions.
    Keep permission grants and client registration explicit.
    """
    rationale = "Reuse the declared name across roles, capabilities and APIs."
    governs = [ref.component("core"), ref.component("db")]
}

ael.Decision("checked_model_composition") {
    title = "05.9.2 Checked composition"
    statement = "Chain single action maps and mix them with model capabilities."
    description = """
    Each actions or use call retains prior types and references.
    Diagnose known duplicates statically and reject visible conflicts at
    registration. Defer multiple maps in one call.
    """
    rationale = "Separate contributions keep duplicate names detectable."
    governs = [ref.component("db")]
}

ael.Decision("model_behavior_authoring") {
    title = "05.9.3 Authoring model behaviors"
    statement = "Use behavior() with plain objects and ordinary factory functions."
    description = """
    Compose nested behaviors through use and actions. Apply the same
    conflict, inference and authorization rules to SDK, application and
    third-party contributions.
    """
    rationale = "Share model behavior without an extra registration system."
    governs = [ref.component("db")]
}

ael.Decision("operation_diagnostics") {
    title = "DECL-03.4 Type errors and diagnostics"
    statement = "Use native TypeScript with targeted hints and shared SDK errors."
    description = """
    Validate untyped declarations at registration. Share actionable,
    redacted diagnostics across ta dev, ta check and ta check --json.
    Include stable codes, severity and known source locations. Fail CI
    on errors. Require no editor plugin or deployment credentials.
    """
    rationale = "Developers and agents need a consistent way to locate and fix errors."
    governs = [ref.component("core"), ref.component("cli")]
}

ael.Decision("operation_approval_binding") {
    title = "DECL-04.1 Requirements and approval"
    statement = "Use requires for prerequisites and approval for consent."
    description = """
    Only .use(approvable) enables approval on model actions. Reject
    unsupported declarations in types and at registration.
    Normalize reviewers and selectors to a policy with a by requirement.
    Accept inline and reusable policies under approval. Preserve independent
    authorization checks and the billing threshold shorthand.
    """
    rationale = "Keep review visible and consistent as policies grow."
    governs = [ref.component("batteries"), ref.component("db")]
}

ael.Decision("operation_vocabulary") {
    title = "DECL-04.2 Shared properties and capability extensions"
    statement = "Share input, output, requires and run. Reserve set for mutations."
    description = """
    Only record mutations allow set. Expose additional model action
    properties through composed capabilities. SDK and custom behaviors
    use the same public contract. Reject conflicts and unsupported keys.
    """
    rationale = "Keep declarations small and expose only applicable options."
    governs = [ref.component("core"), ref.component("db")]
}

ael.Decision("model_behavior_invocation") {
    title = "05.9.4 Behavior invocation"
    statement = "Pass default behaviors directly to use. Call only with arguments."
    description = """
    Keep required arguments mandatory. Apply the same convention and
    composition checks to SDK, application and third-party behaviors.
    """
    rationale = "Parentheses signal a configuration choice or required input."
    governs = [ref.component("db")]
}

ael.Decision("approval_review_lifecycle") {
    title = "APPROVAL-01.2 Business records and review lifecycles"
    statement = "Track review independently for each protected operation."
    description = """
    Apply business changes only on successful authorized execution.
    Preserve decisions through rejection, cancellation and failed attempts.
    Provide submission and withdrawal with a configured default policy.
    Only an unambiguous default exposes a singular review view.
    """
    rationale = "A pending cancellation must leave scheduled benefits intact."
    governs = [ref.component("batteries")]
}

ael.Decision("approval_execution") {
    title = "APPROVAL-01.3 Approval outcomes, execution and retries"
    statement = "Resume automatically after consent unless manual release is required."
    description = """
    Revalidate authority and intent before execution. Use shared durable
    recovery with configurable safe retries. Keep decisions independent
    of execution. Reconcile uncertain dispatch before any retry.
    """
    rationale = "A temporary outage should require neither another vote nor custom orchestration."
    governs = [ref.component("batteries")]
}

ael.Decision("approval_operation_result") {
    title = "APPROVAL-01.3.1 Caller result during review and execution"
    statement = "Infer Operation<T> for actions declaring approval."
    description = """
    Keep ordinary results unchanged. Narrow by state before accessing
    the value. Support explicit durable waiting with typed failures.
    Preserve inspection for void results and conditional review.
    """
    rationale = "Callers need one predictable type even when a policy skips review."
    governs = [ref.component("batteries")]
}

ael.Decision("notification_channels") {
    title = "PKG-01.5 Independent notification channels"
    statement = "Expose independent channels as subpaths of @ta-sdk/notifications."
    rationale = "Apps can add channels while keeping standalone mail lightweight."
    description = """
    Compose channels at the root. Keep @ta-sdk/notifications/mail usable
    without React, inbox storage or other channels. Bind providers explicitly.
    Check access and applicable preferences at delivery. Retry per channel
    under SEC-07.3. Billing works without notifications.
    """
    governs = [ref.component("batteries")]
}

ael.Decision("execution_exports") {
    title = "PKG-01.6 Core declarations and optional runtime adapters"
    statement = "Export job and workflow from core and queue and step from @ta-sdk/core/execution."
    rationale = "Keep declarations together without loading execution drivers in CRUD apps."
    description = """
    Declarations provision nothing. Bind runtime adapters through Alchemy.
    Reject missing bindings before dispatch. Leave adapter packaging open.
    Evaluate native Domain events before adding an SDK event abstraction.
    """
    governs = [ref.component("core"), ref.component("batteries")]
}

ael.Decision("job_queue_selection") {
    title = "EXEC-01 Job dispatch and queue selection"
    statement = "Dispatch through jobs with a default queue and optional shared queues."
    description = """
    Derive queue selection from the job declaration. Share delivery,
    concurrency and retry policies across jobs on a named queue.
    Provision and bind infrastructure through Alchemy.
    """
    rationale = "Moving work to a separate queue should preserve call sites."
    governs = [ref.component("core"), ref.component("batteries")]
}

ael.Decision("effect_visibility") {
    title = "EXEC-02.1 Effect visibility in jobs and workflows"
    statement = "Use generators by default for composition and accept native Effect handlers."
    description = """
    Pass single Effect functions directly to run. Compose with yield*.
    Preserve service requirements and failures across handler forms.
    Keep direct async handlers deferred.
    """
    rationale = "Keep business steps easy to read without requiring runtime setup."
    governs = [ref.component("core"), ref.component("batteries")]
}

ael.Decision("durable_step_boundaries") {
    title = "EXEC-02.2 Durable workflow steps"
    statement = "Derive steps for SDK calls with stable identity and safe recovery."
    description = """
    Support explicit named steps and reusable declarations.
    Keep pure calculations outside checkpoints. Reconcile ambiguous
    external writes before retrying, including inside named steps.
    """
    rationale = "Keep routine workflows readable while preserving safe replay."
    governs = [ref.component("core"), ref.component("batteries")]
}

ael.Decision("stages_and_backup") {
    title = "Native Alchemy stages and optional backup"
    statement = "Use Alchemy stages for environments and @ta-sdk/backup for recovery."
    rationale = "Deploying a stage must work without backup tooling or production data."
    governs = [ref.component("db"), ref.component("backup")]
}

ael.Component("tenancy") {
    parent = ref.component("batteries")
    title = "Workspace tenancy"
    statement = "Tenancy resolves membership on the server and scopes shared records, subscriptions and caches to the selected workspace."
    description = "Reuse an existing membership authority. Moving personal data into a workspace requires an explicit ownership mapping."
}

ael.Component("flags") {
    parent = ref.component("batteries")
    title = "Feature flags"
    statement = "Flag evaluation explains rollout eligibility for a subject in context without granting permissions or paid entitlements."
    preserves = [ref.invariant("decision_parity"), ref.invariant("exposure_counts")]
}

ael.Component("admin") {
    title = "Operator console"
    statement = "Local Admin requires an authenticated loopback session and exposes registered panels according to operator permissions."
    description = "Shared and production routes stay unmounted until explicitly enabled with operator access configured. Clear cached details on context changes."
    preserves = [ref.invariant("decision_parity")]
}

ael.Component("cli") {
    title = "Developer CLI"
    statement = "The CLI previews battery changes, preserves local edits and invokes management operations with the caller's credentials."
    preserves = [ref.invariant("decision_parity"), ref.invariant("repeat_install")]
}

ael.Decision("server_independence") {
    title = "PKG-01.9 Server independence during client and frontend deferral"
    statement = "Server execution, HTTP and OpenAPI require no client or UI packages."
    rationale = "Server-only apps must run without a generated client or UI framework."
    description = """
    Defer client, React, forms and UI packages together with client generation.
    Preserve public operation boundaries for future browser clients.
    """
    governs = [
        ref.component("core"), ref.component("cli"), ref.component("react")
    ]
}

ael.Decision("interop_interfaces") {
    title = "PKG-01.8.1 Application interoperability"
    statement = "Group generated application CLIs and MCP servers in @ta-sdk/interop."
    rationale = "Share typed operations while allowing either interface to run alone."
    description = """
    Select operations explicitly for @ta-sdk/interop/cli and @ta-sdk/interop/mcp.
    Keep ta as the generator host. Require no AI provider or agent runtime.
    Recheck authority on every invocation through either interface.
    """
    governs = [ref.component("core"), ref.component("cli")]
}

ael.Decision("generator_ownership") {
    title = "PKG-01.3 Generator ownership"
    statement = "Packages own generators. The CLI discovers and runs them."
    rationale = "Optional generators should not impose dependencies on unrelated apps."
    description = """
    Use the same extension contract for first-party and third-party generators.
    The CLI scaffolds apps. Database generators follow 05.18.1 and 05.18.2.
    Server-only apps can regenerate schemas without client or HTTP packages.
    """
    governs = [
        ref.component("cli"), ref.component("db"), ref.component("batteries")
    ]
}

ael.Decision("explicit_registration") {
    title = "Explicit public registration"
    statement = "Generators write editable wiring and the application explicitly selects which named operations enter its public API."
    rationale = "Splitting a model into several files must preserve the public API."
    governs = [ref.component("core"), ref.component("cli")]
    rejected_alternatives = { publish_all_exports = "Extracting a private helper into a named export could expose it to clients." }
}
