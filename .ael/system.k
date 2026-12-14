# Product targets from SPEC.md. Add impl.Bind entries as code and tests land.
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

ael.Component("batteries") {
    title = "Optional SaaS capabilities"
    statement = "Each battery supplies reusable server operations while editable application rules determine who can invoke them."
    forbids = [
        ael.Forbid(ref.component("admin")) { reason = "Removing Admin must leave customer operations available." }
        ael.Forbid(ref.component("react")) { reason = "Headless apps use the same server capabilities." }
    ]
}

ael.Component("react") {
    title = "React bindings"
    statement = "React pages invoke public query and action references and use each query's declared freshness strategy."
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

ael.Invariant("repeat_install") {
    category = "consistency"
    title = "Repeatable battery installation"
    statement = "Reinstalling a battery preserves customized rules and existing data and leaves each contribution registered exactly once."
    scope = [ref.component("cli")]
    description = "Pending CRM test: edit the generated workspace rule, reinstall tenancy, then update it and compare the rule, registrations and populated records."
}

ael.Invariant("decision_parity") {
    category = "consistency"
    title = "Consistent flag explanations"
    statement = "Admin and CLI return the same flag decision and reason for the same revision, stage, workspace and subject."
    scope = [ref.component("flags"), ref.component("admin"), ref.component("cli")]
    description = "Pending CRM test: compare both surfaces for one user across two workspaces with different rollout results."
}

ael.Invariant("exposure_counts") {
    category = "consistency"
    title = "Historical exposure counts"
    statement = "Explanations, previews and simulations leave product exposure counts unchanged even when the current decision enables a feature."
    scope = [ref.component("flags")]
    description = "Pending analytics test: compare historical counts before and after inspection, including the case where no evidence exists."
}

ael.State(ref.component("flags"), "rollout") {
    title = "Versioned rollout rules"
    statement = "Each rollout revision identifies the rules used for evaluation and lets editors detect conflicting changes."
    form = "model"
    persistence = "disk"
    access = "owner_only"
    consistency = "A write based on a superseded revision fails."
    description = "The storage provider remains open."
}

ael.Operation(ref.component("flags"), "explain") {
    title = "Explain flag eligibility"
    statement = "The server checks read access and evaluates the scoped rollout for the requested subject."
    reads = [ref.component("flags").state("rollout")]
    post = ["Return the decision, its reason and the evaluated revision without recording exposure."]
    errors = { denied = "Withhold details when the caller lacks read permission." }
    preserves = [ref.invariant("decision_parity"), ref.invariant("exposure_counts")]
}

ael.Operation(ref.component("flags"), "change_rollout") {
    title = "Change flag rollout"
    statement = "The server checks operator write permission and the expected revision before applying a scoped rollout change."
    reads = [ref.component("flags").state("rollout")]
    writes = [ref.component("flags").state("rollout")]
    pre = ["Supply the target stage, scope and expected revision."]
    post = ["Record the actor, stage, outcome and change in the operator audit."]
    errors = {
        denied = "Workspace ownership alone grants no operator rights. Reject direct and mediated requests without applying changes."
        stale = "Leave the current rollout intact and require the editor to review the latest revision."
    }
}

ael.Decision("shared_operations") {
    title = "Shared management operations"
    statement = "Admin, CLI and direct requests use the same server validation and authorization path for each battery operation."
    rationale = "The caller can bypass a panel or invoke an operation with a different identity."
    governs = [ref.component("batteries"), ref.component("admin"), ref.component("cli")]
    rejected_alternatives = { panel_only_checks = "A direct request could bypass a hidden or disabled control." }
}

ael.Decision("explicit_registration") {
    title = "Explicit public registration"
    statement = "Generators write editable wiring and the application explicitly selects which named operations enter its public API."
    rationale = "Splitting a model into several files must preserve the public API."
    governs = [ref.component("core"), ref.component("cli")]
    rejected_alternatives = { publish_all_exports = "Extracting a private helper into a named export could expose it to clients." }
}
