# Throughput and correctness benchmarks

[CLI specification](cli.md) · [Verification](verification.md) · [Report template](benchmark-report.md)

**Proposal for `@ta-sdk/bench`.** Determine how many correct operations an implementation can sustain within a latency budget. Existing native fixtures and the agent developer experience experiments measure different things. Keep their inputs and results separate.

## Workload contract

```sh
ta make:bench contacts
ta bench contacts --duration 60s --concurrency 100 --tenants 10
ta bench contacts --duration 60s --rps 1000 --tenants 10 --seed 42
ta bench contacts --stage benchmark --baseline main --check
ta bench:compare RUN_A RUN_B
```

A proposed `benchmarks/contacts.ts` exports `benchmark({ setup, run, verify, budget })`. Setup seeds authorized actors and isolated workspaces. Run submits one operation with a globally unique sequence and stable retry ID. Verify reconciles IDs with persisted state, including unauthorized attempts and retries. The budget declares required throughput, p95, error rate and correctness constraints. An external generator such as k6 or Artillery can drive requests. Keep fixtures and correctness assertions in ta-sdk.

Use fixed concurrency to measure a closed loop or scheduled arrivals to test a target rate. Reject ambiguous load modes. Record missed starts and generator saturation. Warm up separately, increase load in measured steps, hold steady, then drain and reconcile. Repeat with fresh equivalent data. Report where latency or backlog grows without recovery. Never hide failed attempts.

Local execution is the default. Remote load requires an explicitly authorized isolated benchmark stage, resource and cost limits, an abort policy and cleanup. Do not run load tests as part of ordinary `ta verify`. Local results describe relative overhead in that environment. Production capacity requires representative deployed evidence.

## Comparisons

Compare raw Worker and D1 SQL, Worker with Drizzle, Alchemy Domain on Cloudflare Durable Objects, and Alchemy Domain on Rivet. Keep the public contract, authentication, payload, data shape, consistency target and checks equivalent. Record differences in region, hardware, storage, bindings and deployment. Do not attribute a cross-host difference solely to SDK overhead.

For a database comparison, run the same portable operation against both adapters after [behavioral parity checks](verification.md#convention-acceptance-checks). Record dialect, driver, schema revision, data volume, indexes and transaction guarantees. Compare with native Drizzle on each host separately. Report unsupported capabilities and keep migration timing separate from steady-state throughput.

Within a host compare one aggregate per workspace, one per contact and a hybrid with membership and capacity in aggregates and bulk records in SQL. The hybrid is a hypothesis. Include coordination costs and failure recovery when capacity and records have different owners.

| Scenario | Candidate load | What to inspect |
| --- | --- | --- |
| Hot workspace | 1,000 concurrent users, 100,000 contact creates in one workspace | Serialization, latency and backlog |
| Many workspaces | 10,000 workspaces with 10 users each, 100,000 creates | Scaling and isolation |
| Skew | One workspace sends 80% of requests, 999 share the rest | Tail latency for quiet tenants |
| Last seats | 1,000 distinct authorized additions against 10 remaining seats | Exactly 10 admissions and 990 capacity rejections, no duplicates |
| Live sync | 10,000 subscribers and 100 writes per second | Commit-to-visibility lag, dropped updates, reconnect recovery and memory |
| Overload and recovery | Ramp above the budget, then return to normal traffic | Time to drain, retry amplification and lost writes |

These are scenario targets, not measured capacity. Begin at a safe small scale and state the actual load used.

## Report format

Write **Markdown** to `.ta/bench/<scenario>/<run-id>/report.md` for every run, including failures and comparisons. Print the path on completion. Use a fresh directory for each run. Keep a machine-readable `summary.json` beside it for CI and expose the report path through `--json`. Generate both artifacts from one result. The [template](benchmark-report.md) must be readable directly in a terminal, repository or PR without a viewer.

- Separate offered requests, accepted work, unique durable commits during measurement and final reconciled results after drain. Count a retry only once toward useful throughput. Report request latency separately from commit and live propagation lag.
- Record p50, p95 and p99 with units, sampling window and sample counts. Separate expected business rejections, unexpected failures, timeouts and unknown outcomes. Show outstanding work at the end of the window.
- Compare baseline and candidate under matched workloads. Include absolute values, deltas and per-run variation. Mark unmatched measurements incomparable. State unavailable costs or resource metrics explicitly.
- Any lost write, duplicate committed effect, tenant leak or invariant violation fails the correctness gate. A missing required measurement makes the run incomplete. A budget failure returns nonzero even when correctness passes. Include the exact rerun command with secrets removed.
