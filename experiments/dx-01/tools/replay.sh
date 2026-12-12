#!/usr/bin/env bash
set -eu
# Pass a prepared, unused lab and optional round numbers to replay submitted source.
lab=$1
shift
export DX_WORKER_MODULES="$lab/worker/node_modules"
here="$(cd "$(dirname "$0")" && pwd)"
if [ "$#" -eq 0 ]; then set -- 1 2 3 4 5; fi
for round in "$@"; do
  for phase in base change; do
    for slot in a b c; do
      node "$here/materialize.mjs" "$lab" "$phase" "$slot$round"
    done
    bash "$here/round.sh" "$lab" "$round" "$phase" replay
  done
done
