#!/bin/bash
set -eu
lab=$1
round=$2
phase=$3
version=$4
pids=()
for letter in a b c; do
  id="$letter$round"
  timeout -k 8 120 node "$(dirname "$0")/grade.mjs" "$lab" "$phase" "$id" "$version" &
  pids+=("$!")
done
failed=0
for pid in "${pids[@]}"; do
  wait "$pid" || failed=1
done
exit "$failed"
