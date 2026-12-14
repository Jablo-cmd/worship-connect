#!/usr/bin/env bash
# Runs every supabase/tests/database/*.test.sql against the local stand-in database (scripts/local-stack/db.sh) and prints exact TAP counts.
PORT=${1:-5498}; ROOT=$(cd "$(dirname "$0")/../.." && pwd); fail=0; tot=0; bad=0
for f in "$ROOT"/supabase/tests/database/*.test.sql; do
  out=$(psql -h /tmp -p "$PORT" -U postgres -d wc -X -A -t -v ON_ERROR_STOP=0 -f "$f" 2>&1)
  ok=$(grep -c '^ok ' <<<"$out"); nok=$(grep -c '^not ok ' <<<"$out"); err=$(grep -c 'ERROR:' <<<"$out")
  plan=$(grep -oE '^1\.\.[0-9]+' <<<"$out" | head -1)
  printf '%-48s ok=%-4s not_ok=%-3s errors=%-3s plan=%s\n' "$(basename "$f")" "$ok" "$nok" "$err" "$plan"
  tot=$((tot+ok+nok)); bad=$((bad+nok+err))
  if [ "$nok" -gt 0 ] || [ "$err" -gt 0 ]; then grep -E '^not ok|ERROR:' <<<"$out" | head -8; fi
done
echo "TOTAL assertions=$tot  failures_or_errors=$bad"; [ "$bad" -eq 0 ]
