import ael
import ael.ref

ael.Decision("shared_operations") {
    title = "Shared management operations"
    statement = "Admin, CLI and direct requests use the same server validation and authorization path for each battery operation."
    rationale = "The caller can bypass a panel or invoke an operation with a different identity."
    governs = [ref.component("batteries"), ref.component("admin"), ref.component("cli")]
    rejected_alternatives = { panel_only_checks = "A direct request could bypass a hidden or disabled control." }
}

ael.Decision("execution_authorization") {
    title = "SEC-04 Execution authorization"
    statement = "Bind risk-based authorization to an immutable execution plan."
    description = "Support stricter app policies and recheck before irreversible steps."
    rationale = "Approval must not transfer to a changed artifact or target."
    governs = [
        ref.component("cli"), ref.component("admin"), ref.component("db"),
        ref.component("batteries")
    ]
}

ael.Decision("unified_actor_delegation") {
    title = "SEC-06.1 Unified identity and explicit delegation"
    statement = "Verify the effective actor and executor across all entry points."
    description = "Intersect current grants with executor and delegation limits."
    rationale = "Delegated work must preserve attribution without adding authority."
    governs = [
        ref.component("core"), ref.component("tenancy"), ref.component("cli"),
        ref.component("admin"), ref.component("batteries")
    ]
}

ael.Decision("session_lifecycle") {
    title = "SEC-06.2 Session lifecycle"
    statement = "Apply context-aware security profiles to Better Auth sessions."
    description = "Enforce idle, absolute and authentication freshness limits."
    rationale = "Passive updates and renewal cannot prove fresh user presence."
    governs = [ref.component("core"), ref.component("admin"), ref.component("tenancy")]
}

ael.Decision("session_timeout_profiles") {
    title = "SEC-06.2.1 Human session timeouts"
    statement = "Default to balanced. Offer strict and opt-in extended profiles."
    description = "Apply the SEC-06.2.1 deadlines by verified privilege context."
    rationale = "Longer user sessions must never extend privileged access."
    governs = [ref.component("core"), ref.component("admin"), ref.component("tenancy")]
}

ael.Decision("session_storage") {
    title = "SEC-06.2.2 Session storage and cookie caching"
    statement = "Use the identity database or an explicit Better Auth server store."
    description = "Disable session-data cookie caching by default. Enforce SEC-05."
    rationale = "Login needs no extra infrastructure and revocation stays authoritative."
    governs = [ref.component("core"), ref.component("tenancy"), ref.component("admin")]
}

ael.Decision("concurrent_sessions") {
    title = "SEC-06.2.3 Devices and concurrent sessions"
    statement = "Allow concurrent human sessions with optional atomic account limits."
    description = "Verify ownership and expose only safe session references."
    rationale = "Device labels cannot establish identity or reliably count sessions."
    governs = [ref.component("core"), ref.component("admin")]
}

ael.Decision("session_revocation") {
    title = "SEC-06.2.4 Logout and revocation"
    statement = "Derive revocation scope from the event and allow stricter policies."
    description = "Distinguish confirmed revocation from local cleanup."
    rationale = "Losing one workspace grant should preserve unrelated access."
    governs = [ref.component("core"), ref.component("tenancy"), ref.component("admin")]
}

ael.Decision("cli_authentication") {
    title = "SEC-06.3 CLI authentication"
    statement = "Authenticate on demand through the resource owner’s authority."
    description = "Keep application and Alchemy access separate. No SDK login required."
    rationale = "Automation must never inherit an interactive operator's authority."
    governs = [ref.component("core"), ref.component("cli"), ref.component("tenancy")]
}

ael.Decision("credential_resolution") {
    title = "SEC-06.3.1 Credential ownership and resolution"
    statement = "Use provider credentials and correlate redacted SDK and provider events."
    description = "Keep renewal with the issuer. Report gaps in provider coverage."
    rationale = "Operators need visibility without a shared credential vault."
    governs = [ref.component("core"), ref.component("cli")]
}

ael.Decision("cli_target_selection") {
    title = "SEC-06.3.2 CLI target selection and temporary scope"
    statement = "Infer safe local targets and scope explicit remote selections."
    description = "Verify the target independently of authority. Avoid global state."
    rationale = "Concurrent operators and agents must not redirect each other."
    governs = [ref.component("core"), ref.component("cli"), ref.component("tenancy")]
}

ael.Decision("cli_automation_boundary") {
    title = "SEC-06.3.3 Noninteractive CLI boundary"
    statement = "Authorize SDK operations and leave coding agents to their host."
    rationale = "Scripts and agents share the same authority checks."
    governs = [ref.component("core"), ref.component("cli")]
}

ael.Decision("local_dev_auth") {
    title = "SEC-06.3.4 Local development authentication"
    statement = "Honor configured app authentication by default in ta dev."
    description = "Allow test identity switching only in isolated local development."
    rationale = "Testing roles must never silently bypass the application's login."
    governs = [ref.component("core"), ref.component("cli"), ref.component("tenancy")]
}

ael.Decision("api_key_ownership") {
    title = "SEC-06.4 API key ownership"
    statement = "Expose ApiKey in @ta-sdk/auth with an explicit user or workspace owner."
    description = "Enforce both current authority and the key's operation allowlist."
    rationale = "Personal keys work without tenancy or extra model methods."
    governs = [ref.component("core"), ref.component("tenancy")]
}

ael.Decision("operator_elevation") {
    title = "SEC-06.5 Scoped operator access and temporary elevation"
    statement = "Separate operator grants and elevate only within their scope."
    description = "Enforce expiry and revocation across Admin, CLI and direct calls."
    rationale = "Routine support access should not enable sensitive writes."
    governs = [ref.component("core"), ref.component("admin"), ref.component("cli")]
}

ael.Decision("admin_panels") {
    title = "Optional Admin and automatic battery panels"
    statement = "Include Admin by default and generate editable panel registrations."
    description = "Respect removal and never grant access during installation."
    rationale = "Headless apps can use the same batteries without console code."
    governs = [ref.component("admin"), ref.component("batteries"), ref.component("cli")]
}

ael.Decision("browser_origins") {
    title = "SEC-06.6 Browser origins, host validation and CSRF"
    statement = "Derive stage origins from Alchemy and require explicit exceptions."
    description = "Validate hosts and protect cookie writes across app and Admin."
    rationale = "A preview must never inherit production browser trust."
    governs = [ref.component("core"), ref.component("admin")]
}

ael.Decision("sensitive_authentication") {
    title = "SEC-06.7 MFA and sensitive operation reauthentication"
    statement = "Apply the strongest required proof before sensitive operations."
    description = "Require MFA for privileged production operators and recheck access."
    rationale = "A valid session alone cannot authorize a factor replacement."
    governs = [ref.component("core"), ref.component("admin"), ref.component("tenancy")]
}

ael.Invariant("repeat_install") {
    category = "consistency"
    title = "Repeatable battery installation"
    statement = "Reinstalling a battery preserves customized rules and existing data and leaves each contribution registered exactly once."
    scope = [ref.component("cli")]
    description = "Pending CRM test: edit the generated workspace rule, reinstall tenancy, then update it and compare the rule, registrations and populated records."
}
