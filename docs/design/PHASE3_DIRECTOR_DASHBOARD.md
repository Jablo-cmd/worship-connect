# Phase 3 — Music director dashboard (specification only, NOT implemented)

Scope: a rehearsal-management view for people who run rehearsals. No music-production features.

## 1. Who sees it and what they may see
Audience: anyone for whom `private.reh_perm(org, team, 'rehearsals.manage')` is true for at least one team, plus org-wide managers. Data is limited to the teams they manage (a team leader sees their team; a band/music director sees their teams or the whole organisation). Everything is read through RLS-respecting SECURITY INVOKER views or SECURITY DEFINER RPCs that re-check `reh_perm` and `organisation_id` (same pattern as `my_rehearsal_access`). No service-role use.

## 2. Panels
| Panel | Content | Source |
|---|---|---|
| Upcoming rehearsals | next 5 scheduled rehearsals: title, time, venue, team, song count, "x of y replied" | `director_rehearsal_overview(p_org, p_days default 14)` |
| RSVP statistics | per rehearsal: accepted / tentative / declined / pending / **needs reconfirmation** | same RPC (aggregate of `rehearsal_participants`) |
| Non-responders | people still `pending` (or `needs_reconfirmation`) for a chosen rehearsal, with a one-tap "Nudge" (creates an in-app notification, key `nudge:<participant>:<day>` so it cannot spam) | `rehearsal_non_responders(p_rehearsal)` |
| Attendance overview | last 8 completed rehearsals: present / late / excused / absent rates per team; people with 3+ consecutive absences | `director_attendance_overview(p_org, p_team, p_weeks default 8)` over `attendance_records` + M-063 scoring |
| Decline alerts | declines received in the last 7 days for upcoming rehearsals, grouped by section once Phase 2 exists; a "short of people" flag when accepted < required count | derived from `rehearsal_participants` + `required` |
| Quick actions | Schedule rehearsal (prefilled from last one: same team/venue/time next week via `repeat_rehearsal`), Invite team, Cancel / Restore, Edit time, Mark all present | existing server actions |

## 3. Data/RPC design
All new objects are read-only and additive (one migration, no table changes):
- `director_rehearsal_overview(p_org uuid, p_days int)` returns one row per upcoming rehearsal with counts via `count(*) filter (where response_status = …)`.
- `rehearsal_non_responders(p_rehearsal uuid)` returns membership id + display name + status; caller must pass `can_manage_rehearsal`.
- `director_attendance_overview(...)` aggregates `attendance_records`; excused/absent distinction already exists.
- A notification nudge RPC `nudge_rehearsal_participants(p_rehearsal, p_memberships[])` reusing `private.notify` (kind `rehearsal_nudge` to be added to the kind check).
- Indexes: `(rehearsal_id, response_status)` on `rehearsal_participants` if the overview is slow (expected to be unnecessary below a few thousand rows).
Realtime: the dashboard refreshes on the existing org `ping` topic; no new channel.

## 4. UI
New route `/w/[slug]/director` linked from the menu for managers only (server-side guard, not just hidden link). Mobile first: stacked cards, big tap targets, counts as text not only colour. Empty states in plain language ("Nobody has declined yet."). Print-friendly attendance table.

## 5. Permissions and security tests
- Member (no manage perm) gets 42501 from each RPC and 404 from the page.
- Team leader of team A cannot see team B counts; other organisation sees nothing (pgTAP + integration).
- Nudge limited to participants of the rehearsal; dedupe prevents repeats; actor not notified.
- Browser flow: director sees non-responder list shrink after the member replies.

## 6. Complexity / order
Medium (≈3–4 days): migration + pgTAP (1.5d), page and components (1.5d), browser flow (0.5d). Depends on Phase 1 (done) for nudges; improves a lot with Phase 2 section data but does not require it.

## 7. Risks
Aggregates over attendance must exclude cancelled rehearsals; "required" semantics must be defined (default: everyone invited is required unless `required=false`); privacy — attendance of individuals is visible to managers only, never to peers.

## Implementation note (core delivery)
Built at `/w/[slug]/director` using the read RPCs of M-069 (D-065): at-a-glance counters, next rehearsal, upcoming with reply counts, alerts (declines, reconfirm, running late, unrecorded attendance, repeated absence), recent and cancelled rehearsals, team participation, quick actions. Non-responder reminders and attendance corrections live on the rehearsal page.
