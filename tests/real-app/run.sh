#!/usr/bin/env bash
# Runs the REAL Next.js production build against a local Postgres (all migrations) + PostgREST + the stand-in auth/storage gateway, then drives it in Chromium.
# Needs: root (for the postgres user), PostgreSQL 16 + pgTAP, ffmpeg, Playwright with Chromium, and a PostgREST binary at $POSTGREST (default /var/tmp/pgrst/postgrest).
set -uo pipefail
ROOT=$(cd "$(dirname "$0")/../.." && pwd); cd "$ROOT"
export JWT_SECRET=${JWT_SECRET:-0123456789abcdef0123456789abcdef-test-secret} PGPORT=5498 PORT=54321 REST_PORT=3001
PIDS=(); cleanup() { for p in "${PIDS[@]}"; do kill "$p" 2>/dev/null; done; }; trap cleanup EXIT
sign() { node -e "const c=require('crypto'),b=x=>Buffer.from(x).toString('base64url'),h=b(JSON.stringify({alg:'HS256',typ:'JWT'})),p=b(JSON.stringify({role:process.argv[1],iss:'supabase',exp:4102444800}));console.log(h+'.'+p+'.'+c.createHmac('sha256',process.env.JWT_SECRET).update(h+'.'+p).digest('base64url'))" "$1"; }
ANON=$(sign anon); SVC=$(sign service_role); echo "$ANON" > /var/tmp/anon.jwt
# MIGRATIONS_UPTO=20261214100064 builds the database as production is today (M-064, no M-065). FLOW=<file> picks the browser script. UPLOADS=unset leaves TRACK_UPLOADS_ENABLED unset (paused).
scripts/local-stack/db.sh $PGPORT >/dev/null 2>&1 || { echo "local database failed"; exit 2; }
psql -h /tmp -p $PGPORT -U postgres -d wc -q -X -v ON_ERROR_STOP=1 -f tests/real-app/fixtures.sql || exit 2
rm -rf /var/tmp/wc-files
PGRST_DB_URI="postgresql://authenticator:authenticator@/wc?host=/tmp&port=$PGPORT" PGRST_DB_SCHEMAS=public PGRST_DB_ANON_ROLE=anon PGRST_JWT_SECRET=$JWT_SECRET PGRST_SERVER_PORT=$REST_PORT ${POSTGREST:-/var/tmp/pgrst/postgrest} >/var/tmp/pgrst.log 2>&1 & PIDS+=($!)
node tests/real-app/gateway.mjs >/var/tmp/gw.log 2>&1 & PIDS+=($!)
if [ "${UPLOADS:-true}" = unset ]; then unset TRACK_UPLOADS_ENABLED; else export TRACK_UPLOADS_ENABLED=${UPLOADS:-true}; fi
export CRON_SECRET=local-cron-secret-for-tests
export NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321 NEXT_PUBLIC_SUPABASE_ANON_KEY=$ANON SUPABASE_SERVICE_ROLE_KEY=$SVC
[ -z "${SKIP_BUILD:-}" ] && { rm -rf .next; npx next build >/var/tmp/next-build.log 2>&1 || { echo "next build failed"; tail -20 /var/tmp/next-build.log; exit 2; }; }
node node_modules/next/dist/bin/next start -p 3000 >/var/tmp/next.log 2>&1 & PIDS+=($!)
for i in $(seq 1 30); do curl -s -o /dev/null http://127.0.0.1:3000/login && break; sleep 1; done
[ -n "${ONLY_SERVE:-}" ] && { echo serving; sleep ${ONLY_SERVE}; exit 0; }
node tests/real-app/${FLOW:-flow.mjs}; exit $?
