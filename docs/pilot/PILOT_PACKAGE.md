# WorshipSphere controlled pilot package (1 to 3 choirs / worship teams)

Status: PREPARED. Nothing here has been run against production. Use it only after the release steps in `docs/release/CORE_PLATFORM_RELEASE.md` were approved and executed.

## What the pilot proves
A music director can schedule rehearsals for the right people (whole organisation, one team, several teams, voice parts, instruments, individuals), members get notified in the app, reply with a short note, and the director sees replies, non-responders, alerts and attendance, without chasing people by hand.

## Pilot entry criteria (all must be true)
- [ ] Release plan executed in order: backup confirmed, M-065 to M-069 applied one by one, app deployed, post-deploy health checks green.
- [ ] `TRACK_UPLOADS_ENABLED` is still unset (uploads off). Performance Tracks playback is not part of this pilot.
- [ ] A named pilot owner (the person who answers support messages) and a named technical contact.
- [ ] Participants have been told this is a pilot, what data is stored, and how to report problems.
- [ ] Real Supabase Realtime and Auth checks (see "External verification") were run once on production or a staging project.

## 1. Organisation onboarding
1. Operator creates the organisation (platform admin function; ordinary users cannot create organisations).
2. Set the organisation name, time zone, and slug. Time zone matters: rehearsal times are entered and shown in it.
3. Invite the first Owner by email. Owner signs in and confirms they see the home page.
4. Check: the organisation appears only for its own members (sign in as a second, unrelated test account and confirm it sees nothing).

## 2. Director onboarding (15 minutes, in person or video)
1. Owner invites the music director with the Worship Director (or Team Leader) role.
2. Walk through: Director dashboard, Schedule a rehearsal, the "Who is this for?" picker and its head-count, a reminder, recording attendance.
3. Explain two safeguards: choosing "Everyone" asks for confirmation, and an excused absence is never counted against anyone.
4. Director sets their own voice part and instruments on My details.

## 3. Team setup
1. Create teams (for example Choir, Band, Sound). Teams are generic: use whatever the group calls itself.
2. Add members to teams. People added to a team later are invited automatically to upcoming rehearsals that target that team; people who leave a team lose the invitations it gave them (history and attendance stay).
3. Ask each member to set voice part / instruments on My details. Directors can set them for members (People page) if needed.
4. Team leaders can only schedule for their own team. Organisation-wide and cross-team rehearsals need an organisation-level role.

## 4. Member invitations
1. Director or admin sends invitations from Invite people (email link, expires). Members create an account or sign in, then accept.
2. Check each member can see Home, When I serve, and the bell. Members never see other members' replies, notes or notification rows.

## 5. First rehearsal
1. Director: Rehearsals > Schedule a rehearsal. Title, date and time, venue, objectives, agenda, instructions, songs and focus notes.
2. Pick the audience. Read the head-count line. Create.
3. Members: bell shows an unread count; open the invitation; reply "I will be there / Maybe / I can't come" with an optional short note (no medical details) and "running late" minutes.
4. Director: dashboard shows invited / accepted / declined / maybe / not replied; Remind sends one reminder per person per day.
5. Change the time or venue: accepted members are asked to confirm again and are notified.
6. Cancel and restore once, to see both notices.
7. After the rehearsal: record attendance (present / late / absent / excused). A change is kept in the "Attendance changes" history.

## 6. Notification delivery checks (in-app only)
- Invitation, change, cancel, restore, removal, reminder, announcement: each arrives once per person, never to the person who caused it.
- Bell badge updates within about 30 seconds even if Realtime is unavailable (polling fallback). Realtime is a faster hint only.
- Email, SMS, WhatsApp and web push are NOT included. Tell pilot users to open the app, and do not rely on notifications for urgent changes: phone the group for those.
- Reminders run hourly through the database scheduler (pg_cron). Confirm the job exists after migration (see release plan).

## 7. Support and issue reporting
- One channel only (for example one WhatsApp group or email address) named at kickoff.
- Template: who, which organisation, what page, what you expected, what happened, time, screenshot. Never ask people to send passwords or links containing tokens.
- Triage: (a) cannot sign in, (b) wrong people invited, (c) did not receive a notice, (d) attendance wrong. (b) and (c) are the pilot's key signals: capture the rehearsal title and time, do not edit data until the cause is understood.
- Severity 1 (someone sees another organisation's data): stop the pilot, follow the rollback section, and treat as a security incident.

## 8. Backup and recovery
- Before the first pilot day: confirm a recent Supabase backup (point-in-time recovery if the plan has it, otherwise a manual dump) and write down the time.
- Daily during the first two weeks: note the row counts of organisations, memberships, rehearsals, participants, attendance, notifications.
- Restore drill (staging only, once before go-live): restore the backup to a scratch project and confirm sign-in and one rehearsal load.
- Data correction goes through the app (attendance corrections are audited). Direct SQL edits need a written reason and a second pair of eyes.

## 9. Feedback loop
- Day 3 and day 10 check-ins with the director (15 minutes). Ask: did the right people get invited? did anyone not hear about a change? what did you still do by phone? what was confusing?
- Members: a three-question form after the second rehearsal: easy to reply? easy to find details? did you trust the attendance record?
- Success measures: share of invited members who reply before the rehearsal; time the director spends chasing replies; zero wrong-audience incidents; zero cross-organisation exposure.

## Known limitations (tell the pilot group)
1. In-app notifications only; no email, SMS, WhatsApp or web push.
2. Realtime delivery has only been exercised against a local stand-in. The 30 second polling fallback is the dependable path until it is verified on a real project.
3. Sections are voice parts (lead, soprano, alto, tenor, bass, harmony, other) and instrument names; there is no separate "section" object with its own leader.
4. Rehearsals created before this release have no stored audience; their invitations stay manual and are never changed by team changes.
5. Manual invitations are never removed automatically; only people added by an audience are.
6. Fan-out at large sizes (hundreds of members, many rehearsals at once) has not been load-tested.
7. Repeating rehearsals create a series of separate rehearsals; there is no single "edit the whole series" action.
8. Performance Tracks uploads are off. Playback, queue and offline use of already uploaded tracks are unchanged.
9. Attendance can be recorded only once a rehearsal has started (or within an hour before).
10. Audio validation of tracks is header-level on the server (unchanged and not part of this pilot).

## External verification still required (cannot be proven by the local stand-in)
| Item | How to verify | Pass condition |
|---|---|---|
| Real Supabase Auth sign-in, invitation links, MFA | On staging or production with two test accounts | Sign-in, invitation acceptance and redirect work on the production hostname |
| Real Realtime on `org:{org}:me:{membership}` | Open two browsers (member, director); director invites member | Member's bell updates without a reload in a few seconds; stopping Realtime still updates within 30 s |
| pg_cron reminder job | `select jobname, schedule, active from cron.job where jobname = 'rehearsal-reminders';` then wait one hour with a rehearsal due in under 24 h | One `rehearsal_reminder` row per pending participant, none duplicated |
| Real Storage / track playback unaffected | Play one existing track, check queue and offline | Behaves as before the release |
| Production advisors | Supabase security and performance advisors after migrations | No new ERROR/WARN beyond the baseline of 15 INFO `rls_enabled_no_policy` |
| Mobile devices | Open the director dashboard and a rehearsal on a phone | Readable, no sideways scrolling, buttons reachable |
