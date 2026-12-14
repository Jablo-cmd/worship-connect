#!/usr/bin/env bash
# Builds a throw-away local Postgres 16 with the Supabase stand-in and ALL migrations applied. Usage: scripts/local-stack/db.sh [port]  (needs root or the postgres user)
set -euo pipefail
PORT=${1:-5498}; DIR=/var/tmp/wc-pg-$PORT; B=/usr/lib/postgresql/16/bin; HERE=$(cd "$(dirname "$0")" && pwd); ROOT=$(cd "$HERE/../.." && pwd)
su postgres -c "$B/pg_ctl -D $DIR stop -m immediate" >/dev/null 2>&1 || true
rm -rf "$DIR"; mkdir -p "$DIR"; chown postgres "$DIR"
su postgres -c "$B/initdb -D $DIR -A trust >/dev/null && $B/pg_ctl -D $DIR -o '-p $PORT -k /tmp' -l $DIR.log -w start >/dev/null"
P="psql -h /tmp -p $PORT -U postgres -q -X -v ON_ERROR_STOP=1"
$P -c "create database wc" && $P -c "alter database wc set search_path = \"\$user\", public, extensions"; P="$P -d wc"
$P -f "$HERE/supabase-stub.sql"
# MIGRATIONS_UPTO=<version> stops after that migration (e.g. 20261214100064 = the state production is in today, without M-065).
for f in "$ROOT"/supabase/migrations/*.sql; do
  v=$(basename "$f" | cut -d_ -f1); if [ -n "${MIGRATIONS_UPTO:-}" ] && [[ "$v" > "$MIGRATIONS_UPTO" ]]; then echo "skipping $v (after $MIGRATIONS_UPTO)" >&2; continue; fi
  # pg_cron is not available locally; the stub provides cron.schedule.
  sed -e '/create extension if not exists pg_cron/d' "$f" | $P -f - >/dev/null || { echo "MIGRATION FAILED: $f" >&2; exit 1; }
done
$P -f "$ROOT/supabase/seed.sql" >/dev/null   # synthetic test users (local only)
echo "ready: psql -h /tmp -p $PORT -U postgres -d wc"
