# WorshipSphere — Decision Log

Record confirmed direction, provisional decisions and open questions here. Update this file when a decision changes.

**Statuses:** Accepted, Proposed, Open, Superseded.

## Accepted direction

### D-001 — Multi-tenant SaaS
**Status:** Accepted  
Design for multiple independent church tenants from the beginning. Tenant isolation is foundational and expensive to retrofit.

### D-002 — Global identity, multiple memberships
**Status:** Accepted  
One global user identity may have different memberships and roles in multiple churches.

### D-003 — Flexible organisational hierarchy
**Status:** Accepted  
Support optional campuses, ministries, departments and teams. Small churches must not be forced into enterprise structure.

### D-004 — Cross-department service collaboration
**Status:** Accepted  
Departments and teams collaborate on shared church services while retaining appropriate scoped permissions.

### D-005 — End-to-end worship operations
**Status:** Accepted  
Scope includes people, music, services, rehearsals, communication, meetings and technical production.

### D-006 — Database and server-side security
**Status:** Accepted  
Use PostgreSQL RLS and server-side authorisation. Frontend-only checks are insufficient.

## Proposed technical decisions

### D-007 — Modular monolith
**Status:** Proposed  
Start with modular Next.js application and PostgreSQL backend, not microservices. Reassess when measured requirements justify separation.

### D-008 — Initial stack
**Status:** Proposed  
Next.js, TypeScript, Supabase Auth, PostgreSQL, RLS, Realtime, Storage, Tailwind, shadcn/ui and Vercel. Validate provider limits, pricing and compatibility before production.

### D-009 — Private file storage
**Status:** Proposed  
Private buckets with authorised access and short-lived signed URLs by default.

### D-010 — In-app notifications first
**Status:** Proposed  
Establish internal notification model before multiple external delivery providers.

### D-011 — Responsive web first
**Status:** Proposed  
Mobile-first responsive web experience; defer native apps until product validation.

## Open decisions

### D-012 — Final brand
**Status:** Accepted (2026-12-02): the product is called **Fellowship Divine**, positioned as an all-inclusive church management system with a space per department (see D-045). Visual identity, domain and tagline remain open. The repository name `worship-connect` is unchanged.

### D-013 — Onboarding
Self-service church registration, invitation-led registration or approval/verification?

### D-014 — Campus scope
Include campus management in first production release or later?

### D-015 — Billing
Provider, free tier, pricing dimensions, limits, trial and grace-period behaviour?

### D-016 — Music rights
What content may tenants store? What rights metadata and takedown process are needed?

### D-017 — Chat policy
Retention, editing/deletion, export, moderation and voice-note limits?

### D-018 — Native apps
What adoption and usage evidence justifies Android and iOS apps?

## Database architecture decisions (proposed — awaiting approval)

Raised by the database specification ([DATABASE_ARCHITECTURE.md](DATABASE_ARCHITECTURE.md)). None is implemented. **Proposed** = recommended and designed in; **Open** = needs a product, legal or commercial answer and is *not* assumed by the schema unless stated.

### D-019 — Naming: organisation, not tenant
**Status:** Proposed  
Table `organisations`, column `organisation_id`. "Tenant" stays a conceptual term. Resolves terminology drift between `DOMAIN_MODEL.md` (`tenant_id`) and the product vocabulary.

### D-020 — Tenant integrity by composite foreign keys
**Status:** Proposed  
Every tenant-to-tenant foreign key is `(organisation_id, parent_id)` → parent `(organisation_id, id)`, so cross-tenant references are impossible at schema level, in addition to RLS. Cost: wider keys, `UNIQUE (organisation_id, id)` on every parent.

### D-021 — No membership row before invitation acceptance
**Status:** Proposed  
Membership statuses are `active`, `suspended`, `removed`. The `invited` status in `DOMAIN_MODEL.md` §2 is replaced by the `invitations` table alone, guaranteeing an invitee has no database access before accepting. Consequence: people cannot be pre-assigned before they register (see D-038).

### D-022 — Invitations are e-mail-bound, hashed, single-use
**Status:** Proposed (shareable join links/codes: **Open**, not in v1)  
Acceptance requires the invitee's verified e-mail to match, the raw token is never stored, and failures return one generic error.

### D-023 — System roles are global rows; tenants create custom roles
**Status:** Proposed  
Eight system roles are read-only global rows that evolve with the code; organisations customise by creating custom roles from the permission catalogue. Platform permissions never appear in church roles.

### D-024 — Authorisation is evaluated from live database state; no tenant/role claims in the JWT
**Status:** Proposed  
RLS grants the union of the user's active memberships; every permission check is per-organisation. The selected workspace is a UI filter only. Rejected alternative: a "current organisation" JWT claim (stale after suspension).

### D-025 — Per-church identity; global profile is private to its owner
**Status:** Proposed  
Each church sees `memberships.display_name`/avatar; the global `profiles` row is readable only by its owner, preventing cross-church identity leakage.

### D-026 — Leaders may respond to assignments on a member's behalf
**Status:** Open (recommended: yes, recorded in `responded_by_membership_id`)  
Answers the question in `DOMAIN_MODEL.md` §15. "No response" is never treated as confirmation.

### D-027 — MFA step-up for privileged actions
**Status:** Open (recommended: required for Owner actions; optional per organisation for Admins)  
Ownership transfer, Owner assignment/removal and similar actions call `require_aal2()`.

### D-028 — Push-subscription key protection
**Status:** Proposed  
Encrypt push endpoint keys at rest (Vault/pgsodium) subject to the spike result; keys never logged.

### D-029 — Services may be multi-campus
**Status:** Proposed  
`services.campus_id` is nullable; NULL means multi-campus/organisation-wide (editable only by organisation-scope holders). Assignments may draw from any campus. Partly answers D-014 / `DOMAIN_MODEL.md` §15.

### D-030 — Per-member permission overrides deferred
**Status:** Proposed  
Not in v1. Custom roles, scoped assignments and expiring assignments cover known needs; deny rules harm auditability. Revisit on evidence.

### D-031 — Audit design: append-only, monthly partitions, no raw IP
**Status:** Proposed  
`audit_events` has no foreign key to tenants (survives purge), stores allow-listed field diffs only, and a keyed hash of the client IP instead of the address.

### D-032 — Published-plan model: live rows + immutable revisions
**Status:** Open (recommended as designed)  
Edits to published plans are visible immediately; leaders see an "unpublished changes" indicator; publishing a revision snapshots the plan and notifies members of material changes. Alternative (members see only the last published snapshot until republish) is possible but more complex.

### D-033 — Retention periods
**Status:** Open — requires legal review (e.g. POPIA)  
Proposed defaults are in `DATABASE_ARCHITECTURE.md` §10.3. They are placeholders, not commitments. Related: D-017.

### D-034 — Private conversations are unreadable by every role
**Status:** Proposed (needs explicit confirmation)  
Owners, Admins, moderators and platform staff cannot read direct/group conversations or private channels. Moderation of such content works only from reported-message snapshots.

### D-035 — Realtime: private Broadcast, id-only payloads, no Postgres Changes on content
**Status:** Proposed (pending spike S-2)  
Authorised by RLS on `realtime.messages`; payloads carry identifiers only so a subscription outliving a revocation leaks nothing.

### D-036 — Platform support access through owner-granted, time-boxed grants
**Status:** Proposed  
Support sees metadata freely; content only under an unexpired Owner-created grant (≤72 h) or dual-approved break-glass; always audited and visible to the church's Owners; DMs never.

### D-037 — Unified attendance and tasks
**Status:** Proposed  
One `attendance_records` table for services, rehearsals and meetings (answers `DOMAIN_MODEL.md` §15); one `tasks`/`task_assignees` pair for preparation, practice and meeting action items.

### D-038 — Members without accounts (placeholder members)
**Status:** Open  
Churches often schedule people who have not registered. The schema assumes every membership has an account (D-021). Supporting placeholders requires nullable identities, merge-on-registration and RLS changes; not designed in v1.

### D-039 — File registry and upload lifecycle
**Status:** Proposed (extends D-009)  
Uploads are pre-registered in `files`, validated and scanned before becoming `available`; Storage policies key on that registry; signed URLs ≤60 s.

### D-040 — Music rights gating
**Status:** Proposed — needs legal confirmation (extends D-016)  
Lyrics/chord text and uploaded charts/audio can be stored only when a rights-holder with `music.rights.manage` has set the song's `allow_*_storage` flags after accepting a rights-responsibility policy. External media is linked, never re-hosted. A takedown process is recorded in `platform.takedown_requests`.

### D-041 — Text + CHECK instead of native enums
**Status:** Proposed  
Status/category columns use `text` with `CHECK`, which is easier to evolve in migrations than Postgres enums.

### D-042 — Message partitioning deferred; audit partitioned from day one
**Status:** Proposed  
`messages` stays a single table until measured thresholds are reached (see `DATABASE_ARCHITECTURE.md` §9); this is a known future migration.

### D-043 — Data-subject access to restricted leader notes
**Status:** Open — requires legal advice (risk R-9)  
Members cannot read `member_private_notes` about themselves in the application; how access requests are satisfied must be decided with legal input.

### D-044 — Oracle numbers (member numbers)
**Status:** Accepted (2026-12-02)  
Every membership receives a five-digit number (10000–99999), unique within its church, assigned by the database (`member_numbers`, M-050), immutable and never reused. It is an **identifier for leaders and registers, not a credential**: with only 90,000 values it is guessable, so it must never be used to sign in or prove identity. Visible to the member and to leaders who may see that member's contact details. Different churches may hold the same number. Rejected: sign-in by number (brute-forceable), manual assignment (collisions, no benefit yet).

### D-045 — Department spaces
**Status:** Accepted (2026-12-02)  
A department has a `space` kind (`music`, `finance`, `operations`, `media`, `pastoral`, `general`). A person is a **department member** when they are on an active team inside a non-archived department, or hold a department-scoped role there. After one sign-in the home screen shows a tile per department the person belongs to (structure managers see all). `music` opens the worship tools (song library); the other kinds are empty spaces (people, teams, protection) until their modules exist. Finance features themselves remain out of scope (PRD §11).

### D-046 — MFA for department members, enforced in the database
**Status:** Accepted (2026-12-02); resolves D-027 for department members  
Department members must hold a verified authenticator-app (TOTP) factor: the session JWT must carry `aal = aal2`. Ordinary members are never asked. Enforcement lives in `private.mfa_ok()`, applied inside `my_org_ids`, `my_org_array`, `is_member`, `my_membership_id`, `has_perm` and `has_perm_over_member` (M-051), so a password-only session sees an **empty church** even through direct API calls; the `/mfa` page is only the friendly path. `my_workspaces()` is deliberately ungated and reports `mfa_required` / `mfa_satisfied`. The requirement is `organisation_settings.require_mfa_for_department_members` (default on, platform-only to change; church admins cannot weaken it). Consequences: joining a department team immediately gates that person's password-only sessions; the first enrolment happens at that moment; a lost authenticator needs a platform operator to remove the factor (no self-service recovery yet). SMS codes rejected (cost, weaker). The older `require_aal2()` hook for privileged actions is unchanged and still inert.

### D-047 — Home cells
**Status:** Accepted (2026-12-02)  
Home cells (small groups meeting in homes) are first-class and are **not departments**: cell members are ordinary members and never face the department MFA requirement (D-046). A cell has an area, an optional meeting day/time, an optional **approximate** location (the database column rounds to two decimals, about 1 km; no street address is stored), an optional parent cell (multiplication) and a status of active, inactive or closed. A person belongs to at most one active cell. Leaders and assistants run their own cell (roster, meeting reports); only `cells.manage` appoints leaders and creates cells. Pastors, admins and owners (`cells.view`) see the church-wide picture. **"Active"** combines the manual status with reporting: the status says whether a cell is meant to be running; **needs attention** flags an active cell with no meeting report in 30 days (a new cell gets the same grace period). Growth is derived from the data (cells started, multiplications, closures, attendance by month). The map uses OpenStreetMap tiles, which suit light use; heavy production use needs a tile provider agreement. Per-person attendance, campus-scoped pastors (`cells.view` is organisation-only for now) and editing a cell's location after creation are not built.

### D-048 — Church networks: linked churches under a head office, with a live light
**Status:** Accepted (2026-12-02)  
A ministry such as Fellowship Divine Ministries (head office in Bedford View, branches in Boksburg, Vaal, Krugersdorp, Pretoria East, Atteridgeville and others) is a **network of independent churches**, each its own tenant with its own members, leaders and data. Rejected: modelling branches as campuses of one church (simpler, but the owner chose separate churches). Consequences and rules:
* **Isolation is unchanged.** Linking adds no policy and no grant: a head office reads no row of a branch's tables. It reads **summaries** only, through `network_overview` and `network_cells` (M-055), which derive the network from the caller's own church and accept no client-supplied network id.
* **What the head office sees:** church name, active member count, home-cell counts, cell names/areas/status/approximate location/headcount/last-met date, and whether the church is live. **Never** member names, contacts, messages, files, songs or finances. No leader names are included (revisit if the head office needs them).
* **Consent from both sides.** The head office's Owner (`network.manage`) issues a single-use, hashed, 14-day code; the branch's Owner enters it after reading exactly what will be shared. Either side can end the link at any time and visibility stops immediately. Only headquarters hold `network.view` (Owner, Admin, Pastor); a branch pastor sees only their own church.
* **Live light.** A leader with `live.manage` (Owner, Admin, Pastor, Worship Director) switches "service live" on with an optional title and a duration of 1 to 12 hours. It **expires by itself**, so a forgotten switch cannot leave a church "online" for days. Online means switched on and not expired. Ending it turns the light off at once. The head office's page refreshes every 30 seconds (polling; Realtime cannot authorise cross-church summaries).
* **Audit.** Creating, inviting, linking, leaving and removing are all audit events (severity `security`) on the churches involved.
* Not built: campus-scoped network roles, a head office editing or acting inside a branch, more than one level of hierarchy, automatic "online" from member activity, notifications when a church goes live.

### D-049 — Services and setlists: working copy for planners, published revision for members
**Status:** Accepted (2026-12-02)  
A service has a **working copy** (programme items, songs, sections) that planners edit, and **immutable revisions** created only by publishing. Members read only the **latest published revision** (a JSON snapshot), never the working-copy tables, so a half-finished edit is never seen. Consequences:
* A song chosen for a service **copies** the arrangement's key, tempo, time signature and sections; the library changing later never rewrites a plan, and a song used in any service cannot be deleted. Editing a service's key or structure never touches the library.
* Publishing a changed service creates a new revision with a **plain-language change list** (time moved, item added or removed, key changed, order changed). `is_material` is recorded now so notifications can use it later; no notification is sent yet.
* Cancelling a published service creates a "cancelled" revision, so members see the cancellation with its reason. Restoring returns it to a draft that members still see as cancelled until republished. Completed services are frozen.
* Status is never client-writable; it changes only through `publish_service`, `cancel_service`, `restore_service`, `complete_service`. Permissions are the existing `services.*` set (worship directors create/edit/publish; pastors read drafts and publish; members view published). Campus-scoped holders are limited to their campus; a service with no campus needs organisation scope.
* **Not in this slice:** assignments and member responses, service types/templates/recurring series, service notes, notifications of changes, per-service lyrics and charts (blocked on the copyright acceptance step, D-040), calendar views.

### D-053 — Assignments: slots, invitations, replies and conflicts
**Status:** Accepted (2026-12-02); answers D-026 (leaders may reply for a member: yes, and the row records it). *Numbered D-050 in the M-057 migration header and in earlier notes, written before D-050 to D-052 were assigned to the global-identity decisions below; D-053 is the correct reference.*  
* **One row is one slot** (`service_assignments`): a position on a service, optionally owned by a team, optionally filled by one person. An unfilled slot is how "we still need a drummer" is recorded and shown (in red). Positions are a per-church list (`positions`), loadable from a standard list.
* **Invitations are explicit and only for published services.** Putting a person in a slot tells them nothing; they cannot see it until a planner sends invitations. Replacing the person withdraws the invitation and clears the previous reply and decline reason.
* **A missing reply is never a yes.** Replies are accepted, declined, tentative; everything else is shown as "Awaiting reply". A decline reason is stored apart (`service_assignment_private`), readable only by the person and those who may assign. Members see who is serving, without declined people. A leader may answer on someone's behalf (a phone call); `responded_by_membership_id` records that they did.
* **Conflicts are checked by the database before a person is placed:** another draft or published service overlapping in time, or the person's own unavailable dates (dates only, no reason; visible to the person and to those who may assign them). Nothing is written until a leader acknowledges, and the acknowledgement is recorded on the row.
* **Who may assign follows the slot's team** (`services.assign` by team ancestry): a team leader fills only their own team's slots and sees only those; a slot with no team needs organisation scope. Cancelled or completed services are locked. Assignments are live data and are **not** part of the published revision, so assigning people never creates a "service changed" revision.
* A copied service gets the same slots, **empty**: nobody is assigned silently.
* **Not built:** notifications (people discover requests on Home and My schedule), availability by weekly pattern, skills- and position-based suggestions, swaps between members, arrival-time defaults, reminders, attendance recording after the service.

### D-054 — Rehearsals, attendance and practice tasks
**Status:** Accepted (2026-12-02)  
* A rehearsal belongs to an owning **team** (or the whole church) and optionally prepares a service. Authority follows the team's ancestry: a team leader schedules, invites and records for their own team only. Participants are invited the moment they are added (rehearsals have no draft state) and cannot see a rehearsal before that.
* **RSVPs** are accepted, declined or tentative; silence is "not replied", never a yes; a leader can record an answer given by phone and the row says so. Cancelling shows people the reason; a cancelled rehearsal is locked and cannot be answered. "Repeat weekly" makes up to 12 copies at the same wall-clock time in the church's zone with the same plan and people, nobody pre-answered.
* **Practice plan** copies nothing from the library except a reference (song, optional arrangement, focus notes, minutes); a song used in a rehearsal cannot be deleted. A rehearsal linked to a service can pull in that service's songs (needs access to the service's working copy).
* **Attendance** is recorded by someone holding `attendance.record` for the team, only once the rehearsal has started (one hour of slack), only for participants, and can be corrected afterwards with the old and new status in the audit log. The statuses are present, late, absent and **excused**; excused is never counted as absent and **no reason is stored** (health information is deliberately not collected). A person sees only their own record; others need `attendance.view` for that team. The summary is for leaders and shows excused separately, so it cannot become a ranking or a shaming tool (PRD 6.13).
* **Practice tasks** ("learn the alto line of the bridge by Thursday") are given to chosen participants; each assignee updates only their own progress; leaders see who has done it; others see nothing. Tasks appear on Home and My schedule as "What to practise".
* Notes carry a visibility (everyone invited, or leaders only); issues can be resolved.
* **Not built:** recurring series beyond "repeat weekly", rooms and venues as records, recordings of rehearsals, reminders and notifications, service attendance screens (the table already supports it), member-facing reports.

### D-055 — The copyright acceptance step and lyrics
**Status:** Accepted (2026-12-03), implements D-040 for lyrics; **the policy wording is a working draft and needs legal review** before real churches rely on it (D-016, D-040)  
* **Nothing is stored until the church has attested.** A person with `music.rights.manage` first accepts the church's music-rights policy; the acceptance is recorded (who, when, **version**, in the append-only `policy_acceptances`). Changing the policy text means bumping its version, which asks everyone to accept again. Only after that can they switch lyrics storage on, **one song at a time**, and only if the song's rights basis is recorded and, for a licence or a permission, its reference is too. The platform does not verify rights; it records the church's statement.
* **Storage can be withdrawn.** Switching it off hides the lyrics from everyone except rights managers at once, in every view (library, services, rehearsals, print). Removing the rights basis (or a licence reference) switches it off by itself. A rights manager can **purge** a song's stored lyrics (a takedown); purging is audited, and no audit event ever contains lyric text.
* **Lyrics are read live, never copied into published snapshots**, so a takedown cannot be defeated by an old revision. Each lyric belongs to an arrangement section (`arrangement_section_lyrics`, deviating from the schema spec's `lyrics_text` column so reading can be gated by the flag). A service section now remembers the arrangement section it came from (`source_section_id`), so a service shows exactly the plan's sections, in the plan's order and with its repeats, from the **published** structure for members.
* **Attribution is mandatory:** every lyrics row comes with the copyright holder, year, publisher, licence reference and attribution text the church recorded, and the screens show it under the words.
* Draft arrangements' lyrics are visible to music managers and rights managers only. Members cannot write lyrics; writing needs `music.manage` and storage switched on.
* **Not built:** chord charts and audio (the flags exist but no content type uses them yet), takedown requests from rights holders, per-church licence numbers, lyrics in a member's personal practice view beyond rehearsals and services, projection mode.

## Changing a decision

1. Add or update a decision with reason.
2. Identify affected docs, code and migrations.
3. Document migration and compatibility implications.
4. Update product and architecture specifications.
5. Do not silently implement a conflicting approach.


### D-050 — One global account and personal identity
**Status:** Accepted (2026-12-02)
Every person has one Fellowship Divine authentication identity and one global personal profile across the platform. Church memberships, ministry/team memberships, community memberships and event registrations are separate relationships attached to that identity; they do not create duplicate accounts or profiles. Church-specific display details may be stored on the membership relationship where operationally necessary, but must not become competing global identities. A person may belong to multiple churches and communities. A church administrator may access only the person's data explicitly within that church's authorised workspace scope; global personal activity and relationships outside that church remain private. Account linking/merging must be verified and audited; email is not an immutable user identifier.

### D-051 — Open-by-default public community discovery
**Status:** Accepted (2026-12-02)
Public Fellowship Divine communities are discoverable and open to join immediately without administrator approval. Joining a public community creates only a community-membership relationship; it does not create church membership, ministry membership or pastoral authority. Community owners/moderators retain tools to remove members, restrict posting, block/report abuse and suspend a community under platform policy. Private or unlisted spaces may exist only as explicit exceptions for legitimate privacy/safeguarding needs; they are not the default. Public discovery must not expose private membership lists, prayer requests or other restricted content.

### D-052 — Denomination-neutral platform positioning
**Status:** Accepted (2026-12-02)
Fellowship Divine is denomination-neutral and welcomes Christian traditions without endorsing, privileging or enforcing a denomination or doctrinal statement at platform level. Churches and communities may self-describe their tradition, denomination/affiliation, statement of faith and worship practices, subject to neutral platform content and safety rules. Such self-description is metadata, not a platform endorsement or ranking. Search and discovery must not privilege a denomination by default. The platform must not imply that all participating churches share identical doctrine.

### D-053 — Only platform administrators add churches; people join by invitation
Self-service church creation is removed (M-060 drops `create_organisation`). A platform administrator (`platform.admins`, role `admin` or `superadmin`) adds a church with `platform_create_church(name, slug, timezone, owner email)` and receives a one-time **claim link**. Whoever opens it while signed in becomes the church's Owner (`claim_church`). Only a SHA-256 hash of the link is stored; it works once and expires after 14 days; `platform_reissue_claim` replaces a lost link while the church has no Owner. The link, not the typed email, is the secret, so it stays safe while "Confirm email" is off. Everyone else gets into a church only through a leader's invitation; a signed-in person with no church sees "Ask your church for an invitation". Ordinary members see a short menu (Home, Services, Rehearsals, When I serve, My home cell, My details); leader links (People, Invite people, Church set-up, Contact list, Teams, Church network) appear only for people holding a role above `member`. The menu is cosmetic: the database still decides what anyone can read or do. Operator tools `create_organisation_for` and `grant_platform_admin` are executable by the service role only (used by test fixtures and for the first administrator).

### D-054 — Department letters on member numbers; musicians per song; every song needs key, beat pattern and words
A member number is shown as the department's letters plus the permanent five-digit oracle number (for example `M54992` for Music, `US54992` for Ushers). The stored oracle number never changes (D-044); the letters come from `departments.code` (1–3 capitals, defaulted from the department type: Music M, Finance FN, Operations OP, Media MD, Pastoral PC, editable when the department is added) and follow the person's earliest active team in a coded department. `member_numbers` visibility rules are unchanged, enforced inside `member_display_numbers()`. In a service, planners record each song's musicians (person + position such as Piano or Lead vocal) in `service_song_musicians`; they are readable only by people who may read the working plan (members still see the roster and the published plan). Songs can no longer be saved without a key and a beat pattern, and the song list flags songs that still lack either or have no words.

### D-056 — Spaces: one public space, group spaces, pings, meetings (M-062)
**Status:** Accepted (2026-12-14)
A music organisation has one public space (everyone) and any number of group spaces (Vocals, Band, Engineers, Leadership by default). Each space has chat, announcements, urgent pings that stay on screen until answered with one tap, and instant meetings; any number of meetings can run at once. `channels.manage` creates and populates groups but never reads them. Realtime carries ids only (D-035); the database is read again after each signal.

### D-057 — Attendance consistency score (M-063)
**Status:** Accepted (2026-12-14)
A member's score is points over counted rehearsals: present 100, late 60, absent 0. Excused rehearsals and rehearsals with no register marked are not counted for or against anyone. Ratings: consistent 85+, steady 70-84, irregular 50-69, needs a conversation under 50, and "too early to rate" under 3 counted rehearsals. Everyone sees their own score; others' scores need `attendance.view` for the team. The rule is computed in the database so every screen agrees.

### D-058 — Performance tracks: private bucket, rights confirmation, operator playback (M-064)
**Status:** Accepted (2026-12-14)
Backing tracks, clicks and loops live in a dedicated private bucket (`performance-tracks`), not the general files registry. An upload is registered first (`register_track`, which needs the uploader's rights confirmation and enforces quotas), the browser uploads only to the path issued, then `finish_track` verifies the stored object and marks the track ready; unfinished uploads are readable only by their uploader and managers. Queue items never auto-start unless that item has `auto_next`; the live player cues the next track and waits for a tap by default. Playback is one operator device that preloads every track; there is no multi-device sync. Rights are self-declared, not verified. Archived tracks' objects are not yet physically deleted (a later server job).

### D-059 — Performance tracks V1 hardening (M-065 draft)
**Status:** Proposed (M-065 awaiting approval; everything else in the branch)
Version 1 accepts stereo MP3 and WAV only. Validation reads the real bytes (WAV chunks, MP3 frames confirmed by a second frame, channel count) and the browser also decodes the whole file; the server repeats the byte check in `/api/tracks/verify` before `finish_track`, using the same module. Playback uses one audio element behind a state machine that reports what the element actually does. Tracks can be saved on the device in IndexedDB (verified size and header, keyed by user and organisation, purged on sign-out and on account change); a small service worker lets the Go Live page reload offline after one online visit. Removed tracks' files are queued by `archive_track` and deleted by a daily server job after a 7-day grace; failures are recorded and retried; a file whose track is still referenced is never handed out. Limits: one playback device; rights are self-declared; direct calls to `finish_track` still bypass the server check until it is restricted in a later migration; the 50 MB cap holds only about five minutes of CD-quality WAV.

### D-060 — Rebrand to WorshipSphere (presentation only)
**Status:** Accepted (2026-12-14)
The product is now **WorshipSphere**, a worship and choir management platform for churches, choirs, worship teams and music ministries of any denomination (supersedes the product name recorded earlier in this log). Tagline "Connect. Rehearse. Worship."; parent company Auris Nexus Technologies. The change is presentation only: logo and icons (`public/brand`, generated by `scripts/brand/build-assets.mjs`), web manifest and metadata, a navy and turquoise palette (`brand-*`, `accent-*` tokens in `globals.css`; the old `indigo-*` utilities are remapped to the navy ramp), and user-facing copy. Unchanged on purpose: Supabase project, schema and migrations, auth, storage, environment variables, the Vercel project and domain, the repository name, API routes, the service worker and its cache name, and IndexedDB and storage keys. Historic entries above keep the name that was current when they were written.

## In-app notifications (M-066/M-067) — provisional, awaiting production approval
- In-app only (no email/SMS/WhatsApp/web push). Rows are written by database triggers via `private.notify`, never by clients; recipients read their own rows under RLS; realtime on `org:{org}:me:{membership}` is a best-effort hint, the 30s poll is the fallback.
- De-duplication by `(recipient_membership_id, dedupe_key)`; a changed rehearsal marks accepted/tentative participants `needs_reconfirmation` instead of silently keeping a stale "accepted".
- Rehearsal creation is atomic through `create_rehearsal`; whole-organisation rehearsals invite all active members.


## Core rehearsal platform (M-068/M-069) — provisional, awaiting production approval
### D-061 — Audience targeting is one resolver, stored per rehearsal
A rehearsal's audience is a list of rows (`rehearsal_audiences`): organisation, team, voice part, instrument, or named member. `private.resolve_members` is the single definition of who a row reaches; the picker preview, creation, editing and the automatic sync all call it, so what the director sees counted is what is invited. Voice parts and instruments narrow a chosen team ("Choir + Alto"); with no team they mean that part across the organisation and need organisation-level authority. Every row is permission-checked per element (a team leader cannot widen to the organisation or another team). Previews are read-only and carry the same permission checks.
### D-062 — Sync policy: add and remove only what the audience added
People added by an audience are marked `added_via = 'audience'`. When a person joins a team, changes status, or changes voice part/instrument, upcoming scheduled rehearsals whose audience has rows are re-resolved. Only audience-added people are removed, and never someone with an attendance record, never from a finished, cancelled or completed rehearsal, and never from rehearsals with no stored audience (legacy rehearsals stay manual). Manual invitations are never removed. Audience changes are audited (`rehearsal.audience_set`). Spaces follow linked teams the same way (`space_teams`, `space_members.source_team_id`); hand-added members stay.
### D-063 — "Sections" are voice parts and instruments, not a separate table
Deviation from the Phase 2 design note: sections are modelled as voice-part values (lead, soprano, alto, tenor, bass, harmony, other) and free-text instrument names on the member (with a primary of each), scoped by team when needed. This avoids a second membership structure that could drift from team membership, and works for any ensemble. A first-class section object with its own leader remains possible later without data loss.
### D-064 — RSVP carries a short note and lateness, not health detail
`respond_rehearsal` stores an optional note (cut to 200 characters, visible to the member and managers only) and "running late" minutes (1 to 240; not with "can't come"). The form tells members not to include medical details. Excused absences remain a director decision and never count against a member.
### D-065 — Director dashboard is read-only RPCs gated by rehearsal permission
`director_rehearsal_overview`, `director_alerts`, `team_participation_overview`, `rehearsal_non_responders`, `attendance_corrections` return only rehearsals the caller may manage, so a team leader sees their team and an organisation manager sees all. The page shows a permission message to others. Reminders: an hourly database job (pg_cron) writes one `rehearsal_reminder` per pending participant for rehearsals starting within 24 hours; directors can nudge with one `rehearsal_nudge` per person per day.
### D-066 — Email and web push are deferred
In-app notifications are persistent, recipient-only, deduplicated and polled every 30 seconds with Realtime as a hint. Email/web push need provider accounts, domain authentication and spending approval, which are outside this delivery; they are documented as future work.
