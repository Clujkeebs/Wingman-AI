#!/usr/bin/env bash
# From the repository root. Cache and resume only within the same build.
# bash tools/mini/regression.sh <llama.cpp bin> <GGUF> <report folder> [threads] [port]
set -euo pipefail
bin=$1 model=$2 out=$3 threads=${4:-4} port=${5:-8093}
mkdir -p "$out"
for suite in planning conversation context transfer daily field spoken; do
  cases="tools/mini/$suite-check.json"
  if [[ "$suite" == transfer ]]; then cases=tools/mini/transfer.json; fi
  npx tsx tools/mini/bench.mjs --setup tools/mini/train/setup.json --bin "$bin" --model "$model" \
    --threads "$threads" --port "$port" --cases "$cases" --out "$out/$suite.json" | tee "$out/$suite.txt"
  printf '%s ' "$suite"
  awk -F'|' '/^\| all / { print $3+0 " right, " $4+0 " deferred, " $5+0 " wrong"; found=1 } END { exit !found }' "$out/$suite.txt"
done
