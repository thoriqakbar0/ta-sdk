# Blinded assessment

A fresh Astra evaluator received only the [anonymized observations](blind.json), the scoring rules and the known limitations. It had no stack names or application sources. Here is a summary of its conclusions, with the labels revealed afterward.

- R had the shortest median submission time among passing builds. M had the most complete builds under the original checks. Once private writes were checked separately, M and R tied on completion.
- The workspace correction measures the intended rule more directly. Both sets of counts are needed because the correction changes the ranking.
- Two K submissions failed the complete workflow. A fixed service port and a session policy each blocked several downstream checks. The controls explain those failures without establishing a complete pass.
- Each arm has five independent builds. Repeated race probes add evidence about those builds, without increasing the sample size. Self-recorded submission times include different amounts of testing.
- The next test should use fresh builders, random assignment, an independent clock, and predefined handling for session policies, workspace permissions and infrastructure interruptions.

M was native Alchemy. R was the frozen ta-sdk prototype. K was local Convex. The assessment occurred after the first clean replay and before the second replay finished. The evaluator did not select the scoring rules.
