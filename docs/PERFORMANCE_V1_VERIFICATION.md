# Performance tracks V1: security closure, verification and readiness (Phase 2)

Branch `claude/great-knuth-xxdsz3`. **M-065 is a draft and has NOT been applied to any database.** Production (`worship-connect-prod`) holds M-064 and nothing newer.

## 1. The `finish_track` bypass (D-060)

What M-064's `finish_track` did: check the track was `uploading`, that the caller was the uploader, and that an object existed at the path; then it **overwrote the registered size with the stored size** and ignored the stored type. The server-side audio check (`/api/tracks/verify`) was only a courtesy: a signed-in manager could call the RPC directly, upload any bytes of any size to the issued path (storage checks only the declared type) and make the track `ready`.

Fix in M-065 (smallest change that closes it):

| Hole | Closed by |
| --- | --- |
| Content never checked server-side when the RPC is called directly | `tracks.content_verified_at`, set only by `mark_track_verified()` (service role only, revoked from `public`, `anon`, `authenticated`). `finish_track` raises `not_verified` without it. |
| Stored object could differ from what was registered | `finish_track` requires stored size = registered size and stored type = registered type (`x-wav` = `wav`). |
| An uploader who lost their role could still finish | `finish_track` re-checks `can_manage_tracks`. |
| Generic refusals | Unknown upload, someone else's upload, other organisation, lost right: all `42501 forbidden`. |
| Formats beyond V1 | Table check and bucket allow-list: `audio/mpeg`, `audio/wav`, `audio/x-wav` only. |

Found while testing the real application (not by any earlier test): **only `ready` tracks are readable through storage policies, so the verify route, running as the user, could not read an `uploading` file and every upload would have failed.** The route now reads with the service role (server only) after authenticating the user and reading the track row under the user's own rights. This requires `SUPABASE_SERVICE_ROLE_KEY` on the server (Vercel). Without it the route answers 503 and uploads do not complete.

Proof the tests bite: with M-064's `finish_track` re-installed on the local database, pgTAP `PT-09`, `PT-09b`, `PT-13`, `PT-14` and `PT-16` fail (the bypass is real); with M-065 all 52 `PT-*` assertions pass. Remaining limit: the check reads the first 1 MB and validates headers, frame/chunk structure and size consistency. It does not decode the whole file on the server; the browser does that before upload.

## 2. Fail-closed uploads, the upload switch and the deployment order

**The verify route no longer has any fallback to the old (M-064) flow.** Every step must succeed for a track to reach `ready`. If `mark_track_verified` fails for ANY reason (function missing, permission denied, timeout, database down) the route answers 503 `verification_unavailable`, leaves the track `uploading` (retryable; swept after a day) and never calls `finish_track`. A missing function is not read as "M-065 is not applied yet". The cleanup cron behaves the same way: any failure to claim work is a 503 `claim_unavailable` and nothing is deleted.

**Upload switch.** `TRACK_UPLOADS_ENABLED` (server-only, never `NEXT_PUBLIC_`) must be exactly the string `true` to allow uploads. Unset, empty, `TRUE`, `1`, `yes`, etc. all mean **paused**. When paused the library shows a notice instead of the uploader and `/api/tracks/verify` answers 503 `uploads_paused` before it touches anything. Already-saved tracks, queues and the live console are unaffected.

**What the switch does NOT do:** it does not block the database. `register_track` and `finish_track` are RPCs that any signed-in track manager can call directly with their own session, whatever the switch says (local proof: `tests/real-app/flow-paused.mjs`). Until M-065 is applied, production's `finish_track` is the M-064 version and a manager can make an unverified file `ready` by calling it directly (local proof of the limitation: `tests/real-app/flow-m064.mjs`, section D). Only M-065 closes that. Exposure today: one organisation, 0 tracks, 0 storage objects.

**Cron route.** Vercel Cron sends no session cookie. `src/proxy.ts` used to redirect every signed-out request to `/login`, so the daily cleanup would never have run in production; found by the local cron test. `/api/cron/` is now excluded from the sign-in redirect; the route authenticates itself with `Authorization: Bearer $CRON_SECRET` (401 without it, 503 if the secrets are not configured).

Safe deployment order (nothing below has been done in production):
1. Verify the new app against an M-064-only database in a non-production environment (done locally: section 6; a Supabase preview branch would add real GoTrue/Storage evidence and needs approval because it may cost money).
2. Deploy the app with uploads **paused** (`TRACK_UPLOADS_ENABLED` unset), `SUPABASE_SERVICE_ROLE_KEY` and `CRON_SECRET` set as server variables. With uploads paused the app never calls a function that does not exist yet. The cron answers 503 `claim_unavailable` until M-065 exists; that is expected and deletes nothing.
3. Apply M-065 only after separate explicit approval (checksum-verified; rolled-back dry run already passed on production's real schema, with every fingerprint unchanged afterwards).
4. Verify M-065 read-only (function privileges, queue table RLS and grants, bucket mime list, function bodies by hash) before any upload.
5. Set `TRACK_UPLOADS_ENABLED=true`, redeploy, and only then run the first production MP3 and WAV uploads (separate approval).
6. Rollback of uploads is the switch: set it to anything but `true` and redeploy. No schema rollback is needed.

## 3. M-065 assessment

| Area | Finding |
| --- | --- |
| Compatibility with M-064 | Drops `tracks_mime_type_check` (name confirmed on production), re-adds a narrower check; production has 0 tracks, so it cannot fail on existing rows. New columns are nullable. `finish_track` and `archive_track` are `create or replace` with unchanged signatures. |
| Production schema | Read-only checks on 2026-12-14: M-064 is the last migration; tables have RLS enabled and forced; 13 RPCs are security definer without `anon` execute; bucket private, 50 MB, 9 mime types (M-065 narrows to 3). |
| Storage policies | Unchanged (insert only to issued path while `uploading`; select only for `ready`; no update/delete). Verified by `PT-07` to `PT-19`. |
| Cleanup queue security | RLS enabled and forced, no policy, grants revoked from `anon` and `authenticated`; claim/complete execute for `service_role` only. `PT-20b` to `PT-20d`, and CAT-02b/c (server-only tables have no client privileges). |
| Retry logic | Failure sets `locked_until = now + min(2^attempts, 1440) minutes`; claims stop after 12 attempts. **Gap:** after 12 failures a row waits forever and nothing alerts; query `where done_at is null and attempts >= 12` in monitoring. |
| Idempotency | `storage_path` is unique (`on conflict do nothing`); `complete` on a finished row is a no-op; deleting an already-missing object counts as done. |
| Retention | Files: removed object after a 7-day grace (matches DATABASE_ARCHITECTURE §10.3 "purge job removes object then row": the track row stays as an archived tombstone). Abandoned uploads: queued after 1 day, due immediately. **Gap:** organisation closure does not yet purge the `performance-tracks` bucket. |
| Referenced files | `archive_track` deletes queue items; `add_performance_item` only accepts `ready` tracks; `claim_track_cleanup` re-checks that the track is archived and unreferenced. Tested on a stub (`10` below) and by `PT-21`/`PT-22`. |
| Service-role-only access | `claim`, `complete`, `mark_track_verified` granted to `service_role` only; `private.sweep_abandoned_uploads` to nobody. |
| Catalogue conformance | Adds the `(organisation_id, id)` unique targets and `forbid_org_change` triggers that pgTAP CAT-07/CAT-14 required of M-062/M-064 tables (they failed on the local database before this). `space_members` and `space_reads` have no `id`: trigger only, listed with the other junction tables in CAT-07. |
| Locking | Small tables, `lock_timeout = 10s`. |

### Execution plan (needs your approval)

Pre-checks (read-only, expect these results):
```sql
select max(version) from supabase_migrations.schema_migrations;            -- 20261214121128 (M-064)
select count(*) from public.tracks;                                         -- 0, or note the number and that all mime types are mp3/wav
select count(*) from public.tracks where status = 'uploading';              -- 0 (no uploads in flight)
select allowed_mime_types from storage.buckets where id = 'performance-tracks';
```
Apply: `apply_migration` with the file as is (one transaction). Optionally first run it inside `begin; …; rollback;` on production as a dry run (changes nothing; takes brief locks on four tiny tables).

Post-checks:
```sql
select count(*) from pg_proc where proname in ('mark_track_verified','claim_track_cleanup','complete_track_cleanup') and pronamespace = 'public'::regnamespace;  -- 3
select has_function_privilege('authenticated','public.mark_track_verified(uuid,text)','execute');   -- false
select has_function_privilege('service_role','public.claim_track_cleanup(integer)','execute');       -- true
select relrowsecurity, relforcerowsecurity from pg_class where relname = 'track_file_cleanup';       -- t, t
```
Then upload one MP3 and one WAV through the application and confirm both become `ready` with `content_verified_at` set.

### Recovery (forward only; nothing is dropped)

```sql
-- If uploads must work again immediately (re-installs M-064's finish_track; keeps all data)
-- copy the function body from supabase/migrations/20261214100064_performance_tracks.sql ("create or replace function public.finish_track")
-- If the narrower format check must be loosened:
alter table public.tracks drop constraint tracks_mime_type_check;
alter table public.tracks add constraint tracks_mime_type_check check (mime_type in ('audio/mpeg','audio/mp4','audio/x-m4a','audio/wav','audio/x-wav','audio/ogg','audio/aac','audio/flac','audio/webm'));
-- To stop deletions: remove the cron entry in vercel.json (or unset CRON_SECRET). The queue table is inert without the route.
```
The new columns, queue table and constraints can stay in place.

## 4. Operator permissions

Current rule (unchanged, no new key): `my_track_access` is true for holders of `music.manage` (Owner, Admin, Music Director, Worship Director), `production.manage` at organisation scope (Owner, Admin, Production Lead) or `rehearsals.manage` at any scope (Band Director, Choir Leader, Vocal Coach, Team Leader, Department Leader, plus the above). It gates the Go Live console on the server, and every write. Plain members (`Member` role) can read ready tracks and queues and preview, nothing else.

Findings:
- **Operate = edit.** Nobody can run a performance without also being able to edit tracks and queues. A `Production Lead` is the nearest "Performance Operator" today.
- **Team Leader is not scoped.** `rehearsals.manage` at *any* scope grants org-wide track and performance management, because performances have no team ownership. "Team Leader: manage assigned performances" is therefore not implemented.
- **Playback is local.** The live page snapshots the queue when it loads; editing the queue elsewhere does not change a running console. A member who plays a ready track in their own browser does so with audio they are already allowed to preview; the database cannot and need not prevent that. What is enforced is the console route and all writes.
- **No existing key separates operate from edit.** `production.view` is held by every leader role (including Pastor); `live.manage` means "service is live" and goes to Pastor and others.

Recommendation: for the pilot, keep the current model (operators are managers; give the volunteer operator the Production Lead role or a custom role with `production.manage`). If volunteers must run tracks without edit rights, add **one** key, `performance.operate` (organisation and team scope), granted to Owner, Admin, Music Director, Worship Director, Band Director, Production Lead; gate the console on `manage OR operate` through a `my_performance_access(org)` function returning `manage | operate | view`. That needs a migration (M-066), a matrix/generator update and tests, so it is not done here.

## 5. Upload size

| Format | Data rate | Per 50 MB | Per 100 MB | 5-minute song |
| --- | --- | --- | --- | --- |
| WAV 44.1 kHz / 16-bit stereo | 176.4 KB/s | 4 min 57 s | 9 min 54 s | 52.9 MB |
| WAV 48 kHz / 16-bit stereo | 192.0 KB/s | 4 min 33 s | 9 min 4 s | 57.6 MB |
| WAV 44.1 kHz / 24-bit stereo | 264.6 KB/s | 3 min 18 s | 6 min 36 s | 79.4 MB |
| WAV 48 kHz / 24-bit stereo | 288.0 KB/s | 3 min 2 s | 6 min 3 s | 86.4 MB |
| WAV 96 kHz / 24-bit stereo | 576.0 KB/s | 1 min 31 s | 3 min 2 s | 172.8 MB |
| MP3 128 kbps | 16 KB/s | 54 min 37 s | 109 min | 4.8 MB |
| MP3 192 kbps | 24 KB/s | 36 min 24 s | 72 min | 7.2 MB |
| MP3 256 kbps | 32 KB/s | 27 min 18 s | 54 min | 9.6 MB |
| MP3 320 kbps | 40 KB/s | 21 min 50 s | 43 min | 12.0 MB |

Today's 50 MB cap accepts every MP3 a band would use but **rejects most CD-quality WAV songs longer than 4:57** and any 24-bit WAV longer than about 3 minutes. Recommendation: **100 MB per file**, keep 2 GB per organisation (20 full-size WAVs) until entitlements exist; add a visible "WAV is large; MP3 320 is fine for backing tracks" hint. To raise it you need, together: the bucket `file_size_limit`, the `tracks.size_bytes` check, the Supabase project-wide upload limit in the dashboard (default 50 MB), and `NEXT_PUBLIC_MAX_TRACK_MB` (the application constant, default 50 and **must not exceed the database limit**). For files above about 6 MB Supabase recommends resumable (TUS) uploads on mobile networks; the current single POST is untested above 8 MB here. The browser's full decode used for validation expands audio to float32 (5 min stereo 44.1 kHz = 106 MB, 10 min = 212 MB), which is heavy on phones; at 100 MB, skip the browser decode above roughly 60 MB and rely on the header check plus the server check. Changing the production limit requires an approved migration (a candidate M-066), not made here.

## 6. Real-application verification: what the stand-in is

`scripts/local-stack` and `tests/real-app` run the **real Next.js production build** in Chromium against: a local PostgreSQL 16 with **all 45 migrations and seed users** applied; a real **PostgREST 12.2.3**; and a small gateway that stands in for GoTrue (password sign-in, "who am I") and Storage (upload/download/signed URL, with the real `storage.objects` RLS policies run as the caller, bucket size/type limits, metadata written as Storage does). It is **not Supabase**: no real GoTrue, Storage service, Realtime, edge/CDN behaviour, TUS, or production network. Realtime errors in the browser console are expected; the app falls back to polling.

Run: `scripts/local-stack/db.sh && scripts/local-stack/pgtap.sh` (pgTAP is only valid on a freshly built database), `scripts/local-stack/api.sh npx vitest run`, and the real-app phases:

| Phase | Command | What it proves |
| --- | --- | --- |
| Paused, M-064 database | `MIGRATIONS_UPTO=20261214100064 UPLOADS=unset FLOW=flow-paused.mjs tests/real-app/run.sh` | notice shown, uploader hidden, route 503, no secrets in browser assets, direct `register_track` still works (limitation) |
| Enabled, M-064 database (production's state today) | `MIGRATIONS_UPTO=20261214100064 UPLOADS=true FLOW=flow-m064.mjs tests/real-app/run.sh` | every upload fails closed, nothing reaches `ready`, cron fails closed, direct `finish_track` bypass is real until M-065 |
| Enabled, full migrations (M-065) | `UPLOADS=true tests/real-app/run.sh` | the whole product flow, verification records, mismatch rejection, cleanup cron |

## 7. Device compatibility

See `docs/PERFORMANCE_DEVICE_TESTS.md`. No Android, iOS or audio-interface hardware was available. Phone-sized layouts were exercised only as Chromium emulation.

## 8. Configuration

`NEXT_PUBLIC_MAX_TRACK_MB` (default 50) sets the application's upload cap. It is clamped to 50 until the database limit is raised by an approved migration, so it can only lower the cap today. Server needs `SUPABASE_SERVICE_ROLE_KEY` (never `NEXT_PUBLIC_`) and `CRON_SECRET`.
`TRACK_UPLOADS_ENABLED` must be exactly `true` to allow uploads (default paused; server-only). See section 2 for what it does and does not block.
