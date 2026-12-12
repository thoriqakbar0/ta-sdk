# Reading the evidence

- [Summary](summary.json) contains all build times, missed gates and aggregate medians. `originalPass` preserves the registered checks. `adjustedPass` changes only the private editor classification documented in the [diagnostics](../protocol/diagnostics.md).
- [Ledger](ledger.json) preserves per-gate outcomes. `scores/v1` holds the grading runs, `diagnostics` the workspace and concurrent writes, `session` the newest-login checks and `upgrade` the local data transition. `infra` and `infra-session` retain superseded evaluator failures. `same-port` is the single matched-port diagnosis, and `probe` is the first evaluator smoke run. The replay groups contain clean-install attempts and a second full pass.
- [Blinded input](blind.json) and [assessment](assessment.md) document the interpretation before labels were revealed.
- Trial receipts in [base](submissions/base) and [change](submissions/change) contain source text, recorded timestamps and original file hashes. Some code was generated with a local shared key. These literals are replaced with placeholders, and scratch verification scripts are omitted. Treat all code as experimental.
- [Freeze manifest](freeze.sha256) pins the starting artifacts. [Original grader](grader-v1.sha256) and [current tooling](grader-current.sha256) record the same primary browser assertions. Process cleanup, alternate ports and extra diagnostics changed around those checks.

To verify the arithmetic without running any submitted app, run `python3 tools/verify.py` from the experiment directory. To run an app and repeat the browser checks, follow the [replay guide](../protocol/replay.md).
