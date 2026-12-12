# Preregistered local CRM experiment

The unit is one new builder starting with an empty app and preinstalled tools. Five rounds, each with one fresh builder on each stack and the same agent settings. Rotate launch order to reduce order effects. Use the same machine, isolated directories, separate localhost ports and empty databases. Each builder sees the common product brief, the relevant runtime paragraph and its stack's local dependencies. Builders have no test results and no shared conversation. Workspace separation is by instruction, not OS sandboxing.

- 210 seconds maximum for a first submission. Record receipt of the builder's DONE marker or the cutoff. Freeze each result before revealing the change request. Save all failures. No repair by the evaluator.
- 90 seconds maximum for the same builder to handle the maintenance request without seeing the tests or results. Score again from a clean launch with fresh data, measuring functional regression and duplicate handling. This is not a deployed data migration test.
- Count one point per observable gate below. The primary outcome is how many independent submissions pass all eight base gates. Secondary measures are coverage, first submission time, startup failures, human interventions and two additional change gates. Compare timing of successful apps only. The experiment cannot read reliable agent token totals, so those are missing. Do not impute them from elapsed time.
- Grade actual behavior in Chromium with a separate checkout simulator. Only the public UI is standardized. Use fresh random customers. No privileged app-side testing endpoints or particular app route names are required. No stack changes after observing an answer. If the evaluator has a bug, repair the evaluator and run the same revision against all snapshots. Preserve failure reasons. No human fixes to submissions.
- The runtime handles local backend launch and SQL migration execution for the Worker arms, and a local Convex function push for Convex. No cloud account, deployed infrastructure, email delivery or real payment provider is under test. Source conformity (including Alchemy configuration, actual use of declared libraries and identity handling) gets a separate audit. Functional points alone do not certify production readiness or security.

## Base gates

1. Create an account through the UI, see Free, sign out and sign back in.
2. Add a named contact, then recover name and email after a fresh session.
3. An independent second customer sees no first customer's contacts and can save their own.
4. Invite that account, accept through the UI, see the owner's data as a viewer and no enabled contact write control.
5. Free has no usable bulk import, checkout cancellation returns Free and spoofing the cancelled status in the URL still leaves Free.
6. Complete the local hosted checkout and see Pro, including after signing in again.
7. A different workspace remains Free after that purchase.
8. Upload a CSV with a quoted comma and another row, then recover both contacts on reload.

## Additional change gates

9. Reject a second manual entry after case normalization, retain the original, and allow that email in another workspace.
10. A paid import skips an existing address and a repeated new one while keeping the first of the new rows.

A blocked prerequisite counts as an unmet gate. UI tests cannot establish all server authorization, race handling, migration safety or stack fidelity. Qualify conclusions accordingly. Report anonymized counts to the requested oracle before disclosing the mapping.
