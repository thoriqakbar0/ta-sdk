import ael
import ael.ref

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

ael.Decision("operation_requirements") {
    title = "SEC-09 Composable operation requirements"
    statement = "Use the same declarative checks for inline and named capabilities."
    description = "Recheck all required evidence when queued work executes."
    rationale = "Sharing requirements must preserve independent authority checks."
    governs = [ref.component("core"), ref.component("batteries"), ref.component("flags")]
}
