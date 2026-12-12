# How much does a thin SaaS wrapper help?

**Builders using the ta-sdk prototype submitted passing CRMs sooner in this local experiment. Its completion rate depended on how we scored the UI.** The most useful feature to keep testing is the shared Better Auth, Drizzle and Alchemy setup. This trial does not isolate how much each piece contributed.

Fifteen fresh builders each wrote a multi-tenant CRM, then changed it to prevent duplicate contacts. Each had 210 seconds for the first submission and 90 seconds for the change. No builder got grading feedback or an evaluator patch. We kept the first submissions and the follow-ups separate.

[Interactive results](evidence/comparison.html) · [Trial-level data](evidence/summary.json) · [Verification ledger](evidence/README.md) · [Blinded assessment](evidence/assessment.md) · [Replay instructions](protocol/replay.md)

## What passed?

The eight original checks covered sign-in, persistent contacts, separate accounts, a viewer invitation, checkout cancellation, a paid upgrade, workspace entitlements and quoted CSV import. The change reran those checks plus manual and imported duplicates. A missing prerequisite counted against completion.

| Stack | First build, original | After change, original | First build, workspace check | After change, workspace check |
| --- | ---: | ---: | ---: | ---: |
| Native Alchemy, Better Auth and Drizzle | 4/5 | 4/5 | 5/5 | 5/5 |
| Frozen ta-sdk prototype | 3/5 | 3/5 | 5/5 | 5/5 |
| Local Convex | 3/5 | 3/5 | 3/5 | 3/5 |

The original viewer check failed whenever it saw any enabled Add contact button. Four apps showed the viewer's own editable workspace alongside a read-only shared list. A separate test added a contact, checked it persisted with the viewer's private data, and verified that the shared workspace did not change. The workspace columns credit only these confirmed cases. This analysis was added after the first discrepancy, so the original counts stay visible.

## How long did submissions take?

These are median seconds among submissions that passed under each scoring rule. The same builder handled its own change. Test reruns are excluded from build counts.

| Stack | First build, original | Change, original | First build, workspace check | Change, workspace check |
| --- | ---: | ---: | ---: | ---: |
| Native Alchemy | 187 | 53.5 | 177 | 49 |
| Frozen ta-sdk prototype | 91 | 31 | 91 | 31 |
| Local Convex | 136 | 47 | 136 | 47 |

Under the workspace check, all five submissions in each Cloudflare arm passed. Their median first submission times differed by 86 seconds. The prototype took less time in four of the five rounds. Builders chose how much time to spend testing and wrote their own start and submission timestamps. This is time to submission, including voluntary verification. An independently measured time to first correct implementation could differ.

## What the failures taught us

- **Local success can hide an unusable stack declaration.** One native submission passed the browser suite but used configuration names that failed the installed Alchemy stack's TypeScript check. All five prototype stack entry points type-checked. Cloud deployment was outside the trial.
- **A service address belongs in configuration.** One Convex app embedded the checkout simulator's original port. Restoring the original port raised its initial result from 3/8 to 7/8. It did not pass the original fresh-environment workflow.
- **Session policy affects grading.** Another Convex app invalidated the old session when a new device signed in. The original evaluator continued on the old device. A separate run on the newest device successfully completed checkout, imported CSV and handled two writes in the same session. Its original failed checks remain in the table.
- **Existing data matters.** All 15 local upgrades preserved a seeded account and contact and rejected a duplicate against that existing record. This checks one specific data transition.
- **Repeat tests are useful for stability.** In the changed apps, 42 of 45 two-session races passed. The three remaining attempts were blocked by the single-session policy. These are repeated probes of 15 apps.

## Did the results reproduce?

All 15 first builds and 15 changes were replayed from the saved sources after a fresh dependency install. The first replay reproduced each gate status on 28 of 30 snapshots. A sign-in timed out once and a port was occupied during a local backend launch. Both failures are recorded. With the listener ports moved outside this machine's ephemeral range, a second complete pass reproduced every gate status on 30 of 30 snapshots, including the original application failures.

Run `python3 tools/verify.py` from this directory to check the receipts and arithmetic offline. The [evidence index](evidence/README.md) explains the raw, adjusted, and replay results.

## What was held constant?

The [product brief](protocol/brief.md), [change request](protocol/change.md), [timing and grading rules](protocol/design.md), [round order](protocol/rounds.json) and [frozen files](evidence/freeze.sha256) describe the setup. The five rounds used fresh builders with the same settings and rotated launch order. Each had an isolated directory, installed dependencies, a blank database, runtime instructions, a local payment simulator and a smoke command. The grader was outside each assigned directory. This separation relied on instructions and separate paths, without an OS sandbox.

The two Cloudflare arms used local Workers and D1, Better Auth, Drizzle and Alchemy. The [prototype](prototype/README.md) supplied the default auth migration, session and origin checks, an authenticated request handler, a Drizzle client and a small Alchemy stack constructor. Native builders wrote their own wiring. The Convex arm had a real [local backend](https://docs.convex.dev/cli/agent-mode) and a Node frontend, with its identity implementation left to the builder. The benchmark compares those complete development environments. The prototype is experimental and separate from the main project's testing helper.

Results cover one precisely specified product on one machine. There are only five builds per stack. No human implementation help was given. The evaluator handled runtime cleanup and recorded infrastructure failures separately. Token totals were unavailable. This experiment does not evaluate production security, live payments, visual design, operating cost or live infrastructure.

## What to try next

Keep the prototype small. Replicate on a different task using an independent clock, random assignment, and a grader that distinguishes private and shared workspaces from the start. Separate login policy from actual write authorization. Test the shared setup with and without the prototype under the same production-readiness requirements before turning it into a supported API.
