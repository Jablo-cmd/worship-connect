# Phase 2 — Multi-team and section targeting (architecture only, NOT implemented)

## 1. Problem
`rehearsals.team_id` is a single nullable team, so a rehearsal cannot be "Choir + Band", "Sopranos only" or "Drummers and bass". `add_team_to_space` is a one-off snapshot, so leaving a team does not remove stale access. Members have no voice-part or instrument profile.

## 2. Data model (additive; existing columns stay)
1. **Sections** `sections(id, organisation_id, team_id, name, kind check in ('vocal','instrument','other'), sort_order, archived_at)`; `unique (organisation_id, id)`; composite FK to teams. Seed defaults per team on request: Soprano, Alto, Tenor, Bass / Keys, Guitar, Bass guitar, Drums.
2. **Membership profile** `member_parts(id, organisation_id, membership_id, section_id, is_primary bool, instrument text, voice_range text, notes)`; unique `(membership_id, section_id)`; a member can hold several parts (e.g. tenor + guitar). Visible to the member and to managers of the team; editable by the member (own row) and managers.
3. **Rehearsal audience** `rehearsal_audiences(id, organisation_id, rehearsal_id, kind check in ('organisation','team','section','member'), team_id, section_id, membership_id)` with composite FKs and a check that exactly the right target column is set. A rehearsal has 0..n rows. `rehearsals.team_id` remains the "owning team" used for permissions and is back-filled as one `team` audience row.
4. Optional later: `team_membership_sources` to record *why* someone is in a team (manual vs derived from section) for synchronisation.

All new tables: RLS enabled and forced, `unique (organisation_id, id)`, composite FKs (so CAT-07/08 pass), `forbid_org_change` trigger, select policy by org membership, write only through RPCs.

## 3. Invitation resolution
`resolve_audience(p_rehearsal) returns setof membership_id` = union of: all active members (organisation row); active members of each team row; members holding the section (via `member_parts`); explicit member rows — minus inactive/suspended memberships. `add_rehearsal_participants` and `create_rehearsal` gain `p_audiences jsonb`; they insert participants from `resolve_audience`, then Phase 1 triggers notify automatically (no new notification code needed). A participant keeps their RSVP if an audience edit still includes them; people removed from the audience get `rehearsal_removed`.

## 4. Team-membership synchronisation
- Rule: team membership is the source of truth; space membership and rehearsal participation derive from it.
- Trigger on `team_memberships` insert/update(status)/delete: (a) for future *scheduled* rehearsals whose audience includes that team, add or remove the participant (only if no attendance has been recorded); (b) for spaces created via `add_team_to_space`, record `source_team_id` and keep membership in step (add on join, remove on leave unless added manually).
- Past/completed rehearsals are never touched (attendance history is immutable in spirit).
- All sync runs under `app.notify_suppress` for bulk changes, then sends one digest notification.

## 5. UI
Rehearsal form: an "Who is this for?" picker — Everyone / Teams (multi-select) / Sections (grouped by team) / Specific people — with a live count "42 people will be invited". Member profile: "My part" (voice part, instruments). Director dashboard (Phase 3) groups RSVPs by section.

## 6. Migration/rollout plan
M-A: new tables + RLS + pgTAP; M-B: back-fill `team` audience rows from `rehearsals.team_id` and sections from existing team categories; M-C: RPC changes behind a feature flag; app deploys after DB. Old clients keep working because `team_id` and the existing RPC signatures are unchanged.

## 7. Risks
Policy-recursion in section/audience policies (use SECURITY DEFINER helpers as elsewhere); notification storms on large bulk edits (digest + suppress flag); privacy of voice/instrument data (members and managers only); back-fill must be idempotent and rehearsable on a restored copy; unrealistic audience sizes need a cap (e.g. 500).

## 8. Complexity
Large (≈2 weeks): schema + pgTAP 4d, RPCs + sync triggers 4d, UI 3d, tests/rollout 2d. Depends on Phase 1 (done); Phase 3 benefits.

## Implementation note (core delivery)
As built (M-068): sections are voice parts (enum) and instrument names on the member, optionally scoped by team, rather than a separate `sections` table. See DECISIONS D-063. Audience rows, sync policy and spaces following teams are implemented as designed (D-061, D-062).
