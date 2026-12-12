# Benchmark · <scenario> · <run ID>

**Verdict** — <pass, fail or incomplete> · <primary reason>

<What limited throughput, which workload was affected and what the evidence supports.>

## Environment and workload

| Field | Value |
| --- | --- |
| Source and baseline | <revision, source fingerprint, comparison run ID> |
| Target | <implementation, aggregate boundary, host, stage, region, resources> |
| Storage | <dialect, adapter and version, schema revision, volume, indexes, consistency, parity evidence or reason inapplicable> |
| Client | <generator, version, location and capacity> |
| Workload | <seed, operation mix, payload size, tenant count and skew> |
| Load | <scheduled requests/s or concurrency, missed starts> |
| Timing | <UTC start, warm-up, measurement, drain, repetitions> |
| Dependencies | <local, simulated, sandbox or live for each provider> |

## Results

| Metric | Baseline | Candidate | Delta | Budget | Result |
| --- | ---: | ---: | ---: | ---: | --- |
| Offered requests/s | — | — | — | — | — |
| Accepted operations/s | — | — | — | — | — |
| Unique commits/s during measurement | — | — | — | — | — |
| Request latency p50 / p95 / p99 (ms) | — | — | — | — | — |
| Commit latency p50 / p95 / p99 (ms) | — | — | — | — | — |
| Live propagation p95 (ms) | — | — | — | — | — |
| Unexpected error rate (%) | — | — | — | — | — |
| Queue depth at end / peak | — | — | — | — | — |
| Recovery time (s) | — | — | — | — | — |
| CPU, peak memory and cost per million commits | — | — | — | — | — |

Include sample counts, per-run variation, latency by tenant group and the highest sustained load that passed. Explain missing data. Never substitute zero for an unobserved metric.

## Reconciliation

| Check | Expected | Observed | Verdict |
| --- | --- | --- | --- |
| Unique writes after drain | — | — | — |
| Business rejections | — | — | — |
| Lost writes and duplicate effects | 0 | — | — |
| Tenant leaks and invariant violations | 0 | — | — |
| Unresolved timeouts or pending work | 0 | — | — |

## Reproduce

```sh
# Insert the exact sanitized command, seed and configuration used.
```

Link the JSON summary, raw samples and relevant traces. State any setup, cleanup or comparability limitations.
