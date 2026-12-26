#!/usr/bin/env bash
# Read the combined app + model tables printed by bench.mjs, including local rules.
# All eight suites must be complete. Keep the published model as the floor for each.
set -euo pipefail
case "$1" in
  quick) minimum=(55 14 13 8 6 18 9 16) ;;
  work)  minimum=(67 21 14 10 10 22 12 22) ;;
  *) echo 'Expected quick or work and a results directory.' >&2; exit 2 ;;
esac
reports=(held work regression/planning regression/conversation regression/context regression/transfer regression/daily regression/field)
totals=(105 26 18 12 12 24 16 24)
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
