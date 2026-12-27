#!/usr/bin/env bash
# Read the combined app + model tables printed by bench.mjs, including local rules.
# All nine suites must be complete. Keep the published model as the floor for each.
set -euo pipefail
case "$1" in
  quick) minimum=(55 18 14 8 6 18 10 16 28) ;;
  work)  minimum=(67 23 15 10 10 22 13 22 28) ;;
  *) echo 'Expected quick or work and a results directory.' >&2; exit 2 ;;
esac
reports=(held work regression/planning regression/conversation regression/context regression/transfer regression/daily regression/field regression/spoken)
totals=(105 26 18 12 12 24 16 24 28)
failed=0
for i in "${!reports[@]}"; do
  suite=${reports[i]}
  awk -F'|' -v suite="$suite" -v total="${totals[i]}" -v floor="${minimum[i]}" '
    /^\| all / {
      seen++
      for (i=3; i<=5; i++) if ($i !~ /^ [0-9]+ $/) bad=1
      right=$3+0; defer=$4+0; wrong=$5+0
    }
    END {
      if (seen!=1 || bad || right+defer+wrong!=total || right<floor || wrong!=0) {
        printf "%s failed. Need %d cases, at least %d correct and zero wrong.\n", suite,total,floor
        exit 1
      }
    }' "$2/$suite.txt" || failed=1
done
exit "$failed"
