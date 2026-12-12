#!/bin/bash
set -eu
lab=$1
shift
for r in "$@";do
  pids=()
  for col in a b c; do
    timeout -k 10 120 node "$(dirname "$0")/upgrade.mjs" "$lab" "$col$r" &
    pids+=("$!")
  done
  for pid in "${pids[@]}"; do wait "$pid";done
done
