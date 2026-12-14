# Core platform release package: M-065 to M-069 (PREPARED; NOTHING EXECUTED)

Candidate: branch `claude/worshipsphere-core-delivery` (see the final commit in the delivery report). Parent live build: `e158bd2` on production, database at M-064.
Nothing in this document has been applied. Every step below needs separate, explicit approval.

## What ships
| Migration | File | Purpose | Reversible? |
|---|---|---|---|
| M-065 | `20261214100065_track_formats_and_cleanup.sql` | Closes the `finish_track` verification bypass; stereo MP3/WAV only; cleanup | Forward-fix only |
| M-066 | `20261215100066_rehearsal_invites_and_announcer_fix.sql` | Whole-organisation invitations, atomic `create_rehearsal`, announcements without needing read access | Functions replaceable; no data change |
| M-067 | `20261215100067_notifications.sql` | `notifications` table, triggers, RLS, `mark_*` RPCs, announcement uniqueness | New objects only; drop to undo (loses notifications) |
| M-068 | `20261215100068_audience_targeting_and_profiles.sql` | Voice parts, instruments, rehearsal audiences, `space_teams`, sync triggers, targeted create / preview / set audience | New objects + 2 columns (`added_via`, `source_team_id`); drop to undo |
| M-069 | `20261215100069_director_dashboard_and_rsvp.sql` | Instructions, reschedule tracking, RSVP note / running late, director read RPCs, nudge, hourly reminder job | New columns and functions; unschedule job to undo |

M-062 to M-064 are APPLIED and unchanged. M-065 to M-069 are unapplied. Do not edit M-062 to M-064.

## Preconditions (all must be true before step 1)
1. Written approval from the owner for each of: database migrations, app deployment, the cron job being created.
2. Backup: a Supabase backup (PITR marker or manual dump) taken after the last user activity you care about; record its time and who took it. Confirm you can restore it (see pilot package "Backup and recovery").
3. Vercel production env check (names only, never print values): `SUPABASE_SERVICE_ROLE_KEY` exists, `CRON_SECRET` exists, `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` exist, `TRACK_UPLOADS_ENABLED` is NOT set. No env var is added or changed by this release.
4. Supabase: `pg_cron` extension present (it is on production). M-069 creates the job only if the extension exists.
5. Confirm the production migration history first (`list_migrations`): last applied must be the M-064 entry. Production stamps differ from repository file names; apply by name with the migration tool, never `db push`.
6. Confirm no other session is deploying.

## Order (database first, then app)
Apply each migration separately, verify, then continue. Stop at the first problem.

| Step | Action | Verify before continuing |
|---|---|---|
| 1 | Apply M-065 | `finish_track` refuses an unverified track (see "Post-migration SQL checks"); tracks page still lists existing tracks; uploads still off |
| 2 | Apply M-066 | `select proname from pg_proc where proname = 'create_rehearsal'` accepts the `p_audience` argument; old app (e158bd2) still creates rehearsals |
| 3 | Apply M-067 | `notifications` exists with RLS enabled and forced; kinds list includes `rehearsal_reminder`, `rehearsal_nudge`; 0 rows |
| 4 | Apply M-068 | new tables exist with RLS forced; run the advisors |
| 5 | Apply M-069 | `select jobname, schedule, active from cron.job where jobname = 'rehearsal-reminders'` returns 1 active row |
| 6 | Security + performance advisors | No new ERROR/WARN beyond the baseline (15 INFO `rls_enabled_no_policy`) |
| 7 | Deploy the app (preview build of the candidate commit, check, then promote; same method as e158bd2) | Health checks below |

Why this order: the new app calls functions that exist only after M-066 to M-069. A new app on an old database degrades (rehearsal creation fails with a generic message, pages still load) so never deploy the app first. The old app on the fully migrated database was tested and works (76 of 76 browser checks), so the database step is safe to do ahead of the app and can wait indefinitely.

Compatibility matrix (local stand-in verification; see delivery report):
| App | Database | Result |
|---|---|---|
| old (e158bd2) | M-064 | production today |
| old (e158bd2) | M-069 | works (76/76 browser checks) |
| new | M-069 | works (all browser flows) |
| new | M-064 / M-065 | pages load, rehearsal creation shows a generic error, no crash |

## Idempotency and re-running
Migrations M-067 to M-069 are NOT re-runnable (re-applying them fails on "already exists", which is safe: nothing changes). M-066 is re-runnable. Apply each exactly once with the migration tool, which runs a migration in one transaction, so a failure leaves nothing half-applied. Never re-apply by hand. Verified locally: clean replay of all 48 files, and upgrade from the M-064 state with M-065 to M-069 each applied in its own transaction, both giving identical results (all database tests pass).

## Post-migration SQL checks (read-only)
```sql
select count(*) from public.notifications;                                    -- 0 on day one
select relname, relrowsecurity, relforcerowsecurity from pg_class
 where relname in ('notifications','rehearsal_audiences','member_voice_parts','member_instruments','space_teams');   -- all true / true
select jobname, schedule, active from cron.job where jobname = 'rehearsal-reminders';
select has_function_privilege('anon', 'public.set_my_profile(uuid,text[],text,text[],text)', 'execute');   -- false
select count(*) from public.rehearsals where status = 'scheduled';           -- unchanged from before
```

## Post-deploy health checks
1. `/login` returns 200; sign in as an existing user; Home loads; the bell shows 0.
2. `/w/<slug>/rehearsals`, `/w/<slug>/director`, `/w/<slug>/me` load (director page shows the permission message for a non-manager and the empty state for a manager).
3. Create one test rehearsal as the owner for one team; the invited member sees a notification; cancel it; both notices arrive. Clean up through the app (cancel), not SQL.
4. `/api/cron/track-cleanup` still answers as before (401 without the secret; do not print or test with the real secret unless approved).
5. Tracks page still shows the paused-uploads notice; one existing track plays; the queue and offline cache are untouched. `public/sw.js` is unchanged in this release.
6. Runtime logs for the new deployment: no errors in the first 15 minutes.
7. Vercel and Supabase env: no variable added; `TRACK_UPLOADS_ENABLED` still unset.

## Rollback
- App: promote the previous production deployment `dpl_BynHy4WxLPnh32xWoA9SNAthnWXR` (e158bd2); instant, no rebuild. It works against the migrated database.
- Database is forward-fix. Do not run down-scripts in production. If a migration misbehaves:
  - M-069: `select cron.unschedule('rehearsal-reminders');` stops reminders immediately; the rest is inert without the new app.
  - M-068/M-067: leave in place and roll the app back. The new tables are unused by the old app. Dropping them destroys data (audiences, profiles, notifications) and needs separate approval.
  - M-066/M-065: functions can be restored from their previous definitions (kept in migration history). M-065 tightens verification; do not revert it.
- Non-reversible effects to be aware of: notifications created and attendance records written during the release stay; audience-added invitations that were removed by team sync are not restored automatically.
- Restore from backup only for data loss, and only with approval (loses changes made after the backup).

## Cron and secret handling
Reminders run inside the database (pg_cron), not through the Vercel cron secret. The existing `CRON_SECRET` route behaviour is unchanged. Never print env values; check names only. The service-role key is server-only and was verified absent from every browser asset in each browser run.

## Uploads
`TRACK_UPLOADS_ENABLED` must remain unset. Nothing in this release enables uploads or changes Storage policies. Verify after deploy (health check 7).

## Not covered / external verification
See `docs/pilot/PILOT_PACKAGE.md` ("External verification still required"). In short: real Supabase Auth, Realtime and Storage were not exercised; everything here was verified on a local stand-in (Postgres 16 + PostgREST + a small auth/storage gateway).
