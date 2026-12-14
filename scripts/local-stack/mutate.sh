#!/usr/bin/env bash
# Deliberate-sabotage ("mutation") check for the rehearsal / audience / notification security tests.
# For each mutation: rebuild a clean local database, break ONE rule in the live database (the repository is never touched), run the named pgTAP files, and
# require at least one assertion to FAIL. A mutation that no test notices ("SURVIVED") means a test gap and fails this script.
# Usage: scripts/local-stack/mutate.sh [port]
PORT=${1:-5498}; HERE=$(cd "$(dirname "$0")" && pwd); ROOT=$(cd "$HERE/../.." && pwd)
P="psql -h /tmp -p $PORT -U postgres -d wc -X -q -v ON_ERROR_STOP=1"
survived=0; caught=0
# fn <signature> <search> <replace>  → rewrite one function's source
fn() { echo "select replace(pg_get_functiondef('$1'::regprocedure), \$q\$$2\$q\$, \$q\$$3\$q\$) as d \gset
select (:'d' = pg_get_functiondef('$1'::regprocedure)) as same \gset
\if :same
  \echo MUTATION_NOT_APPLIED
\endif
:d" ; }
run() { # name | tests (space-separated numbers) | sql
  local name=$1 tests=$2 sql=$3 eq=${4:-}
  "$HERE/db.sh" "$PORT" >/dev/null 2>&1 || { echo "db build failed"; exit 2; }
  out=$(printf '%s\n' "$sql" | $P -f - 2>&1); if grep -q MUTATION_NOT_APPLIED <<<"$out" || grep -q ERROR <<<"$out"; then echo "BROKEN-MUTATION  $name  ($out)" | head -3; survived=$((survived+1)); return; fi
  bad=0
  for t in $tests; do f=$(ls "$ROOT"/supabase/tests/database/${t}_*.test.sql); o=$(psql -h /tmp -p $PORT -U postgres -d wc -X -A -t -v ON_ERROR_STOP=0 -f "$f" 2>&1); bad=$((bad+$(grep -c '^not ok' <<<"$o")+$(grep -c 'ERROR:' <<<"$o"))); done
  if [ "$bad" -eq 0 ] && [ -n "$eq" ]; then echo "EQUIVALENT $name  (redundant second check: $eq)"; return; fi
  if [ "$bad" -gt 0 ]; then echo "CAUGHT    $name  ($bad failing assertions)"; caught=$((caught+1)); else echo "SURVIVED  $name"; survived=$((survived+1)); fi
}
A='private.check_audiences(uuid,uuid,jsonb)'
run "check_audiences: org-level permission removed"        "015" "$(fn "$A" "if not private.reh_perm(p_org, null, 'rehearsals.manage') then" "if false then")"
run "check_audiences: team-scope permission removed"       "015" "$(fn "$A" "a.team_id is null or not private.reh_perm(p_org, a.team_id, 'rehearsals.manage')" "false")"
run "check_audiences: owner-team permission removed"       "015" "$(fn "$A" "if not private.reh_perm(p_org, p_owner_team, 'rehearsals.manage') then" "if false then")" "every caller of check_audiences has already passed the same owner-team test"
run "preview_audience: permission removed"                 "015" "$(fn 'public.preview_audience(uuid,uuid,jsonb)' "if not private.reh_perm(p_org, private.audience_owner(p_team, p_audiences), 'rehearsals.manage') then" "if false then")"
run "set_rehearsal_audience: manage check removed"         "015" "$(fn 'public.set_rehearsal_audience(uuid,jsonb)' "if not private.can_manage_rehearsal(p_rehearsal) then" "if false then")"
run "nudge: manage check removed"                          "016" "$(fn 'public.nudge_rehearsal_participants(uuid,uuid[])' "if not private.can_manage_rehearsal(p_rehearsal) then" "if false then")"
run "non_responders: manage check removed"                 "016" "$(fn 'public.rehearsal_non_responders(uuid)' "if not private.reh_perm_id(p_rehearsal, 'rehearsals.manage') then" "if false then")"
run "attendance_corrections: view check removed"           "016" "$(fn 'public.attendance_corrections(uuid)' "if not private.reh_perm_id(p_rehearsal, 'attendance.view') then" "if false then")"
run "director_alerts: membership check removed"            "016" "$(fn 'public.director_alerts(uuid,integer)' "if private.my_membership_id(p_org) is null then" "if false then")"
run "director_overview: membership check removed"          "016" "$(fn 'public.director_rehearsal_overview(uuid,integer,integer)' "if private.my_membership_id(p_org) is null then" "if false then")"
run "director_overview: per-rehearsal permission filter removed" "016" "$(fn 'public.director_rehearsal_overview(uuid,integer,integer)' "and private.reh_perm(p_org, r.team_id, 'rehearsals.manage')" "and true")"
run "set_member_profile: members.manage check removed"     "015" "$(fn 'public.set_member_profile(uuid,text[],text,text[],text)' "not private.has_perm(v_org, 'members.manage')" "false")"
run "sync: deletes manually invited people too"            "015" "$(fn 'private.sync_rehearsal_audience(uuid)' "and p.added_via = 'audience'" "and true")"
run "sync: removes people who already have attendance"     "015" "$(fn 'private.sync_rehearsal_audience(uuid)' "and not exists (select 1 from public.attendance_records a where a.rehearsal_id = p_rehearsal and a.membership_id = p.membership_id);" ";")"
run "sync: rewrites finished rehearsals (history)"         "015" "$(fn 'private.sync_rehearsal_audience(uuid)' "r.ends_at <= now()" "false")"
run "policy: rehearsal_audiences readable by every member" "015" "alter policy rehearsal_audiences_select on public.rehearsal_audiences using (true);"
run "policy: space_teams readable by everyone"             "015" "alter policy space_teams_select on public.space_teams using (true);"
run "trigger: team membership sync disabled"               "015" "alter table public.team_memberships disable trigger team_memberships_sync;"
run "trigger: membership status sync disabled"             "015" "alter table public.memberships disable trigger memberships_audience_sync;"
run "grant: authenticated may write rehearsal_audiences"   "001 015" "grant insert, update, delete on public.rehearsal_audiences to authenticated;"
run "grant: authenticated may write member_voice_parts"    "001 015" "grant insert, update, delete on public.member_voice_parts to authenticated;"
run "grant: anon may execute set_my_profile"               "015" "grant execute on function public.set_my_profile(uuid,text[],text,text[],text) to anon;"
run "grant: authenticated may execute resolve_members"     "015" "grant execute on function private.resolve_members(uuid,jsonb) to authenticated; grant usage on schema private to authenticated;"
run "rls: rehearsal_audiences row security disabled"       "001 015" "alter table public.rehearsal_audiences disable row level security;"
run "notify: recipients may insert notifications"          "014" "grant insert on public.notifications to authenticated;"
run "notify: select policy open to the organisation"       "014" "alter policy notifications_select on public.notifications using (true);"
echo "caught=$caught survived_or_broken=$survived"; [ "$survived" -eq 0 ]
