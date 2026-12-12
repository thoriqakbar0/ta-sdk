# Replay a saved trial

The submissions are research fixtures. They are untrusted generated code and may contain unsafe demo shortcuts. Use a disposable machine or container without credentials. Do not deploy them or use real data. Linux, Node 26, npm, Python 3 and Chromium for Playwright are assumed. Run these commands in the experiment directory with the main repo's npm dependencies installed.

```sh
npx playwright install chromium
lab=$(mktemp -d)
node tools/setup-lab.mjs "$lab"
bash tools/replay.sh "$lab" 1
```

The number selects one round, including three apps before and after the change. Omit the number for all five rounds. Use a fresh lab for a new run. The first Convex run downloads a pinned local backend into the isolated lab home if it is not already cached. Only synthetic data and local checkout requests are used. Each app has a separate loopback listener. Do not run the same trial in two labs simultaneously, since ports are deterministic.

The raw scores appear under `$lab/scores/replay`. To run supplementary checks after a replay of round one, use

```sh
export DX_WORKER_MODULES="$lab/worker/node_modules"
bash tools/round.sh "$lab" 1 base diagnostics
bash tools/round.sh "$lab" 1 change diagnostics
```

Local credentials and ad hoc check scripts are excluded from published sources. Each receipt lists the original hashes, omitted filenames and number of substituted local key placeholders. Materialization gives each placeholder a new random value and checks the resulting files before launch. New installs can record different startup durations.

Use `sha256sum -c evidence/freeze.sha256` to check the brief, launchers, dependency locks, prototype and round order. The original grader digest and current grader digest are recorded separately. The browser checks match both.

The local data-upgrade and session diagnostics are separate commands. A complete round must have been materialized in both phases first. Continue with the same lab and DX_WORKER_MODULES value.

```sh
bash tools/upgrades.sh "$lab" 1
bash tools/round.sh "$lab" 1 base session
bash tools/round.sh "$lab" 1 change session
```

The data-upgrade check restarts the same local database and applies only new D1 migration filenames. A new random fixture key can be inserted into sanitized sources when reconstructing a snapshot. The original upgrade series used each builder's local keys. The stored outcomes came from those original local runs.

## Running a new comparison

1. Freeze a new brief and scoring rules in a new directory. Keep these recorded results unchanged. Start the grader separately from the builder checkout.
2. For each independent builder, run `node tools/prepare.mjs trial-name native 20100 "$lab" "$lab/worker/node_modules" "$lab/preflight/node_modules"` from this directory. Use a distinct trial name and a loopback port block of at least four consecutive free ports per builder. Replace native with prototype or convex as needed.
3. Provide only the resulting builder directory and the [builder instructions](instructions.md). Set DX_HOME to the actual lab home. Preserve the entire submission at the time limit or the DONE marker, whichever comes first. Then release the [change request](change.md) to the same builder with a new 90-second budget.
4. The recorded pilot's capture and aggregation scripts assume the trial IDs and assignments in [rounds.json](rounds.json). To reuse those scripts, create the same five sets of three IDs in an empty lab, run `python3 tools/capture.py "$lab" 1 base` as the builders start, then `python3 tools/capture.py "$lab" 1 change` when they begin their second task. For this phase use START2 and DONE2 as markers. Each capture waits up to 75 seconds for a start marker. Use separate source copies for a new experiment and keep results outside this report.
5. For a published replication, replace builder-recorded timestamps with a monotonic clock controlled by the evaluator. Use a sandbox and an independent random assignment. The pilot's builder instructions were a cooperative boundary.
