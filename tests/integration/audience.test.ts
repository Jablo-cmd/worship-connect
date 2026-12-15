// AUD-API-*: audience targeting, member profiles, director read models, team-change sync, through the real API with real JWTs.
// SQL-level coverage: supabase/tests/database/015_audience_targeting.test.sql and 016_director_dashboard.test.sql.
import { describe, it, expect, inject, beforeAll, afterAll } from 'vitest'
import { adminClient, login, rows, denied, bandDirectorFor } from '../helpers/clients'

const w = inject('world')
const planner = bandDirectorFor(w)
beforeAll(() => planner.grant())
afterAll(() => planner.revoke())
const at = (h: number) => new Date(Date.now() + h * 3600000).toISOString()
const must = <T>(r: { data: T; error: { message: string } | null }, what: string): T => { if (r.error) throw new Error(`${what}: ${r.error.message}`); return r.data }
type Created = { rehearsal_id: string; invited: number }[]
let teamReh = '', orgReh = '', partReh = ''

describe('AUD-API: profiles', () => {
  it('a member sets their own voice part and instrument; invalid parts are rejected; nobody sets another member\'s', async () => {
    const [dan, ivan, carol] = [await login('dan'), await login('ivan'), await login('carol')]
    expect((await dan.client.rpc('set_my_profile', { p_org: w.orgA, p_voice_parts: ['alto'], p_primary_voice: 'alto', p_instruments: ['Piano'], p_primary_instrument: 'Piano' })).error).toBeNull()
    expect((await dan.client.rpc('set_my_profile', { p_org: w.orgA, p_voice_parts: ['kazoo'], p_primary_voice: null, p_instruments: [], p_primary_instrument: null })).error).not.toBeNull()
    expect((await ivan.client.rpc('set_my_profile', { p_org: w.orgA, p_voice_parts: ['bass'], p_primary_voice: 'bass', p_instruments: [], p_primary_instrument: null })).error).toBeNull()
    expect((await ivan.client.rpc('set_member_profile', { p_membership: w.mem.dan.A, p_voice_parts: ['bass'], p_primary_voice: null, p_instruments: [], p_primary_instrument: null })).error).not.toBeNull()
    expect((await carol.client.rpc('set_member_profile', { p_membership: w.mem.dan.A, p_voice_parts: ['bass'], p_primary_voice: null, p_instruments: [], p_primary_instrument: null })).error).not.toBeNull()   // team leader has no members.manage
    const mine = must(await dan.client.from('member_voice_parts').select('voice_part').eq('membership_id', w.mem.dan.A), 'read') as { voice_part: string }[]
    expect(mine.map((m) => m.voice_part)).toEqual(['alto'])
  })
  it('profiles are not writable directly, and another organisation cannot read them', async () => {
    const [dan, heidi] = [await login('dan'), await login('heidi')]
    expect((await dan.client.from('member_voice_parts').insert({ organisation_id: w.orgA, membership_id: w.mem.dan.A, voice_part: 'tenor' })).error).not.toBeNull()
    expect(rows(await heidi.client.from('member_voice_parts').select('id').eq('organisation_id', w.orgA))).toBe(0)
  })
})

describe('AUD-API: targeting and authority', () => {
  it('a team leader targets their own team; the whole organisation and other teams are refused', async () => {
    const carol = await login('carol')
    teamReh = (must(await carol.client.rpc('create_rehearsal_targeted', { p_org: w.orgA, p_team: w.ids.team1, p_service: null, p_title: `Team ${w.runId}`, p_starts: at(72), p_ends: at(74), p_location: null, p_agenda: null, p_objectives: null, p_audiences: [{ kind: 'team', team_id: w.ids.team1 }] }), 'team') as Created)[0].rehearsal_id
    expect(rows(await (await login('dan')).client.from('rehearsal_participants').select('id').eq('rehearsal_id', teamReh))).toBe(1)
    expect(rows(await (await login('ivan')).client.from('rehearsals').select('id').eq('id', teamReh))).toBe(0)
    const bad = (aud: unknown[], team: string | null) => carol.client.rpc('create_rehearsal_targeted', { p_org: w.orgA, p_team: team, p_service: null, p_title: 'Nope', p_starts: at(72), p_ends: at(74), p_location: null, p_agenda: null, p_objectives: null, p_audiences: aud })
    expect((await bad([{ kind: 'organisation' }], w.ids.team1)).error).not.toBeNull()
    expect((await bad([{ kind: 'team', team_id: w.ids.team2 }], w.ids.team1)).error).not.toBeNull()
    expect((await bad([{ kind: 'voice_part', voice_part: 'alto' }], w.ids.team1)).error).not.toBeNull()   // org-wide part needs org-level authority
    expect(rows(await carol.client.from('rehearsals').select('id').eq('title', 'Nope'))).toBe(0)           // atomic: nothing left behind
  })
  it('nobody plans organisation-wide any more; a leader can still add a named person; other organisations are never invited', async () => {
    const [alice, carol, heidi, ivan] = [await login('alice'), await login('carol'), await login('heidi'), await login('ivan')]
    expect((await alice.client.rpc('preview_audience', { p_org: w.orgA, p_team: null, p_audiences: [{ kind: 'organisation' }] })).error).not.toBeNull()   // not even the owner
    expect((await alice.client.rpc('create_rehearsal_targeted', { p_org: w.orgA, p_team: w.ids.team1, p_service: null, p_title: 'Owner plan', p_starts: at(96), p_ends: at(98), p_location: null, p_agenda: null, p_objectives: null, p_audiences: [{ kind: 'team', team_id: w.ids.team1 }] })).error).not.toBeNull()
    expect(rows(await alice.client.from('rehearsals').select('id').eq('title', 'Owner plan'))).toBe(0)
    orgReh = (must(await carol.client.rpc('create_rehearsal_targeted', { p_org: w.orgA, p_team: w.ids.team1, p_service: null, p_title: `Plus Ivan ${w.runId}`, p_starts: at(96), p_ends: at(98), p_location: null, p_agenda: null, p_objectives: null, p_audiences: [{ kind: 'team', team_id: w.ids.team1 }, { kind: 'member', membership_id: w.mem.ivan.A }] }), 'plus') as Created)[0].rehearsal_id
    const parts = must(await carol.client.from('rehearsal_participants').select('membership_id').eq('rehearsal_id', orgReh), 'parts') as { membership_id: string }[]
    expect(new Set(parts.map((p) => p.membership_id)).size).toBe(parts.length)                              // no duplicate invitations
    expect(rows(await ivan.client.from('rehearsals').select('id').eq('id', orgReh))).toBe(1)
    expect(rows(await heidi.client.from('rehearsals').select('id').eq('id', orgReh))).toBe(0)
    const x = await carol.client.rpc('create_rehearsal_targeted', { p_org: w.orgA, p_team: w.ids.team1, p_service: null, p_title: 'Cross', p_starts: at(96), p_ends: at(98), p_location: null, p_agenda: null, p_objectives: null, p_audiences: [{ kind: 'member', membership_id: w.mem.ivan.B }] })
    expect(x.error ? true : (must(x, 'x') as Created)[0].invited === 0).toBe(true)                          // a membership of another organisation reaches nobody
    expect(rows(await heidi.client.from('notifications').select('id').eq('organisation_id', w.orgA))).toBe(0)
  })
  it('a part within a team narrows it; the audience definition is visible to managers only', async () => {
    const [carol, dan, ivan] = [await login('carol'), await login('dan'), await login('ivan')]
    partReh = (must(await carol.client.rpc('create_rehearsal_targeted', { p_org: w.orgA, p_team: w.ids.team1, p_service: null, p_title: `Altos ${w.runId}`, p_starts: at(120), p_ends: at(122), p_location: null, p_agenda: null, p_objectives: null, p_audiences: [{ kind: 'voice_part', voice_part: 'alto', team_id: w.ids.team1 }] }), 'part') as Created)[0].rehearsal_id
    const ids = (must(await carol.client.from('rehearsal_participants').select('membership_id').eq('rehearsal_id', partReh), 'p') as { membership_id: string }[]).map((p) => p.membership_id)
    expect(ids).toEqual([w.mem.dan.A])                                                                       // dan is the team's alto; felix is not
    expect(rows(await carol.client.from('rehearsal_audiences').select('id').eq('rehearsal_id', partReh))).toBe(1)
    expect(rows(await dan.client.from('rehearsal_audiences').select('id').eq('rehearsal_id', partReh))).toBe(0)
    expect(rows(await ivan.client.from('rehearsal_audiences').select('id').eq('rehearsal_id', partReh))).toBe(0)
  })
  it('members cannot change an audience, nudge, or read director data', async () => {
    const [dan, heidi] = [await login('dan'), await login('heidi')]
    expect(denied(await dan.client.rpc('set_rehearsal_audience', { p_rehearsal: partReh, p_audiences: [{ kind: 'organisation' }] }))).toBe(true)
    expect(denied(await dan.client.rpc('nudge_rehearsal_participants', { p_rehearsal: partReh, p_memberships: null }))).toBe(true)
    expect(denied(await dan.client.rpc('rehearsal_non_responders', { p_rehearsal: partReh }))).toBe(true)
    expect(rows(await dan.client.rpc('director_rehearsal_overview', { p_org: w.orgA }))).toBe(0)
    expect(denied(await heidi.client.rpc('director_alerts', { p_org: w.orgA }))).toBe(true)
    expect(denied(await heidi.client.rpc('team_participation_overview', { p_org: w.orgA }))).toBe(true)
    expect(denied(await heidi.client.rpc('preview_audience', { p_org: w.orgA, p_team: null, p_audiences: [{ kind: 'organisation' }] }))).toBe(true)
  })
})

describe('AUD-API: replies, director views, sync', () => {
  it('a reply with a short note and lateness is the invitee\'s own; long notes are cut; nobody else can answer through it', async () => {
    const [dan, ivan, carol] = [await login('dan'), await login('ivan'), await login('carol')]
    const mine = (must(await dan.client.from('rehearsal_participants').select('id').eq('rehearsal_id', teamReh), 'mine') as { id: string }[])[0].id
    expect((await ivan.client.rpc('respond_rehearsal', { p_participant: mine, p_status: 'accepted', p_note: 'x', p_late_minutes: null })).error).not.toBeNull()
    expect((await dan.client.rpc('respond_rehearsal', { p_participant: mine, p_status: 'accepted', p_note: 'a'.repeat(500), p_late_minutes: 10 })).error).toBeNull()
    const row = (must(await carol.client.from('rehearsal_participants').select('response_note,running_late_minutes').eq('id', mine), 'row') as { response_note: string; running_late_minutes: number }[])[0]
    expect(row.response_note.length).toBe(200); expect(row.running_late_minutes).toBe(10)
    expect((await dan.client.rpc('respond_rehearsal', { p_participant: mine, p_status: 'declined', p_note: null, p_late_minutes: 10 })).error).not.toBeNull()   // late + declined is contradictory
    expect(rows(await (await login('ivan')).client.from('rehearsal_participants').select('response_note').eq('id', mine))).toBe(0)
  })
  it('the leader sees who has not replied and can remind them; members get one reminder per day', async () => {
    const [carol, dan, alice0] = [await login('carol'), await login('dan'), await login('alice')]
    expect(denied(await alice0.client.rpc('rehearsal_non_responders', { p_rehearsal: orgReh }))).toBe(true)      // the owner does not plan or manage rehearsals; the band leader does
    const non = must(await carol.client.rpc('rehearsal_non_responders', { p_rehearsal: orgReh }), 'non') as unknown[]
    expect(non.length).toBeGreaterThan(0)
    expect(must(await carol.client.rpc('rehearsal_non_responders', { p_rehearsal: teamReh }), 'team non') as unknown[]).toBeDefined()
    const before = rows(await dan.client.from('notifications').select('id').eq('rehearsal_id', teamReh).eq('kind', 'rehearsal_nudge'))
    must(await carol.client.rpc('nudge_rehearsal_participants', { p_rehearsal: orgReh, p_memberships: null }), 'nudge')
    must(await carol.client.rpc('nudge_rehearsal_participants', { p_rehearsal: orgReh, p_memberships: null }), 'nudge again')
    const got = rows(await (await login('ivan')).client.from('notifications').select('id').eq('rehearsal_id', orgReh).eq('kind', 'rehearsal_nudge'))
    expect(got).toBe(1)                                                                                      // duplicate reminders suppressed
    expect(rows(await dan.client.from('notifications').select('id').eq('rehearsal_id', teamReh).eq('kind', 'rehearsal_nudge'))).toBe(before)
  })
  it('leaving a team removes the access it gave; joining adds it; history is kept', async () => {
    const admin = adminClient(); if (!admin) return                                                          // fixture-only operation (no client RPC exists for it)
    const [alice, felix] = [await login('alice'), await login('felix')]
    const count = async () => rows(await alice.client.from('rehearsal_participants').select('id').eq('rehearsal_id', teamReh).eq('membership_id', w.mem.felix.A))
    expect(await count()).toBe(1)                                                                            // felix was on the team when it was scheduled
    expect(rows(await felix.client.from('rehearsals').select('id').eq('id', teamReh))).toBe(1)
    must(await admin.from('team_memberships').update({ status: 'inactive' }).eq('team_id', w.ids.team1).eq('membership_id', w.mem.felix.A), 'leave')
    expect(await count()).toBe(0)
    expect(rows(await felix.client.from('rehearsals').select('id').eq('id', teamReh))).toBe(0)               // no stale access
    must(await admin.from('team_memberships').update({ status: 'active' }).eq('team_id', w.ids.team1).eq('membership_id', w.mem.felix.A), 'rejoin')
    expect(await count()).toBe(1)
  })
  it('a suspended organisation exposes nothing through the new functions', async () => {
    const admin = adminClient(); if (!admin) return
    const [alice, dan] = [await login('alice'), await login('dan')]
    const was = (must(await admin.from('organisations').select('status').eq('id', w.orgA).single(), 'status') as { status: string }).status
    try {
      must(await admin.from('organisations').update({ status: 'suspended' }).eq('id', w.orgA), 'suspend')
      expect(rows(await dan.client.from('rehearsals').select('id').eq('id', teamReh))).toBe(0)
      expect(denied(await alice.client.rpc('director_alerts', { p_org: w.orgA }))).toBe(true)
    } finally { must(await admin.from('organisations').update({ status: was }).eq('id', w.orgA), 'unsuspend') }
  })
})
