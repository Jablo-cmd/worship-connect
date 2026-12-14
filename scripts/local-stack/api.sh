#!/usr/bin/env bash
# Starts PostgREST + the stand-in auth/storage gateway on a freshly built local database (no fixtures) and runs the given command with SUPABASE_* set.
#   scripts/local-stack/api.sh npx vitest run
set -uo pipefail
ROOT=$(cd "$(dirname "$0")/../.." && pwd); cd "$ROOT"
export JWT_SECRET=${JWT_SECRET:-0123456789abcdef0123456789abcdef-test-secret} PGPORT=5498 PORT=54321 REST_PORT=3001
PIDS=(); trap 'for p in "${PIDS[@]}"; do kill "$p" 2>/dev/null; done' EXIT
sign() { node -e "const c=require('crypto'),b=x=>Buffer.from(x).toString('base64url'),h=b(JSON.stringify({alg:'HS256',typ:'JWT'})),p=b(JSON.stringify({role:process.argv[1],iss:'supabase',exp:4102444800}));console.log(h+'.'+p+'.'+c.createHmac('sha256',process.env.JWT_SECRET).update(h+'.'+p).digest('base64url'))" "$1"; }
scripts/local-stack/db.sh $PGPORT >/dev/null 2>&1 || { echo "local database failed"; exit 2; }
PGRST_DB_URI="postgresql://authenticator:authenticator@/wc?host=/tmp&port=$PGPORT" PGRST_DB_SCHEMAS=public PGRST_DB_ANON_ROLE=anon PGRST_JWT_SECRET=$JWT_SECRET PGRST_SERVER_PORT=$REST_PORT ${POSTGREST:-/var/tmp/pgrst/postgrest} >/var/tmp/pgrst.log 2>&1 & PIDS+=($!)
node tests/real-app/gateway.mjs >/var/tmp/gw.log 2>&1 & PIDS+=($!)
sleep 3
SUPABASE_URL=http://127.0.0.1:54321 SUPABASE_ANON_KEY=$(sign anon) SUPABASE_SERVICE_ROLE_KEY=$(sign service_role) "$@"
