// REH-API-*: rehearsals through the real API with real JWTs: scheduling authority, invitations and RSVPs, attendance privacy, practice tasks.
// SQL-level coverage (every rule, with deliberate-breakage checks) is in supabase/tests/database/008_rehearsals.test.sql.
import { describe, it, expect, inject, beforeAll, afterAll } from 'vitest'
import { login, rows, denied, bandDirectorFor } from '../helpers/clients'

const w = inject('world')
const planner = bandDirectorFor(w)
beforeAll(() => planner.grant())
afterAll(() => planner.revoke())
const at = (hoursFromNow: number) => new Date(Date.now() + hoursFromNow * 3600000).toISOString()
const must = <T>(r: { data: T; error: { message: string } | null }, what: string): T => { if (r.error) throw new Error(`${what}: ${r.error.message}`); return r.data }
let future = '', past = '', songId = '', taskId = ''

describe('REH-API: scheduling and invitations', () => {
  it('a team leader schedules for their own team only', async () => {
    const [alice, carol] = [await login('alice'), await login('carol')]          // carol leads Team 1
    songId = (must(await alice.client.from('songs').insert({ organisation_id: w.orgA, title: `Practice ${w.runId}` }).select('id').single(), 'song') as { id: string }).id
    future = (must(await carol.client.from('rehearsals').insert({ organisation_id: w.orgA, team_id: w.ids.team1, title: `Thursday ${w.runId}`, starts_at: at(72), ends_at: at(74) }).select('id').single(), 'future') as { id: string }).id
    past = (must(await carol.client.from('rehearsals').insert({ organisation_id: w.orgA, team_id: w.ids.team1, title: `Last week ${w.runId}`, starts_at: at(-3), ends_at: at(-1) }).select('id').single(), 'past') as { id: string }).id
    expect((await carol.client.from('rehearsals').insert({ organisation_id: w.orgA, team_id: w.ids.team2, title: 'Not mine', starts_at: at(72), ends_at: at(74) })).error).not.toBeNull()
    expect((await carol.client.from('rehearsals').insert({ organisation_id: w.orgA, title: 'Church-wide', starts_at: at(72), ends_at: at(74) })).error).not.toBeNull()
    expect((await carol.client.from('rehearsals').update({ status: 'completed' }).eq('id', future).select()).error).not.toBeNull()   // status is not client-writable
  })

  it('inviting the team makes the rehearsal visible to exactly those invited, and members cannot schedule', async () => {
    const [carol, dan, ivan] = [await login('carol'), await login('dan'), await login('ivan')]
    expect(rows(await dan.client.from('rehearsals').select('id').eq('id', future))).toBe(0)                  // not invited yet
    for (const id of [future, past]) expect(must(await carol.client.rpc('add_rehearsal_participants', { p_rehearsal: id, p_memberships: null, p_whole_team: true }), 'invite')).toBeGreaterThanOrEqual(2)
    expect(rows(await dan.client.from('rehearsals').select('id').eq('id', future))).toBe(1)
    expect(rows(await ivan.client.from('rehearsals').select('id').eq('id', future))).toBe(0)                 // not on the team, not invited
    expect((await dan.client.from('rehearsals').insert({ organisation_id: w.orgA, team_id: w.ids.team1, title: 'Sneaky', starts_at: at(72), ends_at: at(74) })).error).not.toBeNull()
    expect(denied(await dan.client.rpc('add_rehearsal_participants', { p_rehearsal: future, p_memberships: [w.mem.ivan.A], p_whole_team: false }))).toBe(true)
  })

  it('a reply is the invitee\'s own; silence stays pending; a leader can answer for them and it is recorded', async () => {
    const [carol, dan, ivan] = [await login('carol'), await login('dan'), await login('ivan')]
    const mine = (await dan.client.from('rehearsal_participants').select('id,response_status').eq('rehearsal_id', future)).data as any[]
    expect(mine.length).toBe(1); expect(mine[0].response_status).toBe('pending')
    expect((await ivan.client.rpc('rsvp_rehearsal', { p_participant: mine[0].id, p_status: 'accepted' })).error).not.toBeNull()
    expect((await dan.client.rpc('rsvp_rehearsal', { p_participant: mine[0].id, p_status: 'accepted' })).error).toBeNull()
    const all = (await carol.client.from('rehearsal_participants').select('membership_id,response_status').eq('rehearsal_id', future)).data as any[]
    expect(all.find((p) => p.membership_id === w.mem.dan.A).response_status).toBe('accepted')
    expect(all.filter((p) => p.response_status === 'pending').length).toBeGreaterThanOrEqual(1)               // carol herself has not replied
    expect((await carol.client.rpc('rsvp_rehearsal', { p_participant: mine[0].id, p_status: 'tentative' })).error).toBeNull()
    expect(((await carol.client.from('rehearsal_participants').select('responded_by_membership_id').eq('id', mine[0].id).single()).data as any).responded_by_membership_id).toBe(w.mem.carol.A)
  })
})

describe('REH-API: practice plan and notes', () => {
  it('the leader plans songs; a participant reads the plan and only the notes meant for participants', async () => {
    const [carol, dan] = [await login('carol'), await login('dan')]
    expect((await carol.client.rpc('add_rehearsal_song', { p_rehearsal: future, p_song: songId, p_focus: 'Bridge harmonies' })).error).toBeNull()
    expect((await carol.client.from('rehearsal_notes').insert([
      { organisation_id: w.orgA, rehearsal_id: future, kind: 'note', body: 'Bring folders', visibility: 'participants' },
      { organisation_id: w.orgA, rehearsal_id: future, kind: 'issue', body: 'Altos weak (leaders only)', visibility: 'leaders' }])).error).toBeNull()
    expect(rows(await dan.client.from('rehearsal_songs').select('id').eq('rehearsal_id', future))).toBe(1)
    expect(rows(await dan.client.from('rehearsal_notes').select('id').eq('rehearsal_id', future))).toBe(1)
    expect(rows(await carol.client.from('rehearsal_notes').select('id').eq('rehearsal_id', future))).toBe(2)
    expect((await dan.client.from('rehearsal_notes').insert({ organisation_id: w.orgA, rehearsal_id: future, body: 'hax' })).error).not.toBeNull()
  })
})

describe('REH-API: attendance and practice tasks', () => {
  it('the leader records attendance once it has started; a member sees only their own record', async () => {
    const [carol, dan] = [await login('carol'), await login('dan')]
    expect(denied(await carol.client.rpc('record_attendance', { p_rehearsal: future, p_membership: w.mem.dan.A, p_status: 'present' }))).toBe(true)   // not started
    expect((await carol.client.rpc('record_attendance', { p_rehearsal: past, p_membership: w.mem.dan.A, p_status: 'late' })).error).toBeNull()
    expect(must(await carol.client.rpc('mark_all_present', { p_rehearsal: past }), 'all present')).toBeGreaterThanOrEqual(1)
    const mine = (await dan.client.from('attendance_records').select('membership_id,status').eq('rehearsal_id', past)).data as any[]
    expect(mine.length).toBe(1); expect(mine[0]).toMatchObject({ membership_id: w.mem.dan.A, status: 'late' })
    expect(denied(await dan.client.rpc('record_attendance', { p_rehearsal: past, p_membership: w.mem.dan.A, p_status: 'present' }))).toBe(true)
    expect(denied(await dan.client.rpc('rehearsal_attendance_summary', { p_org: w.orgA, p_team: w.ids.team1 }))).toBe(true)
    expect((await carol.client.rpc('rehearsal_attendance_summary', { p_org: w.orgA, p_team: w.ids.team1 })).error).toBeNull()
  })
  it('a practice task reaches only the chosen participant, who alone updates their progress', async () => {
    const [carol, dan, ivan] = [await login('carol'), await login('dan'), await login('ivan')]
    taskId = must(await carol.client.rpc('create_practice_task', { p_rehearsal: future, p_title: `Learn the alto line ${w.runId}`, p_song: songId, p_due: at(48), p_assignees: [w.mem.dan.A] }), 'task') as string
    expect(((await dan.client.rpc('my_tasks', { p_org: w.orgA })).data as any[]).some((t) => t.task_id === taskId)).toBe(true)
    expect(rows(await ivan.client.from('tasks').select('id').eq('id', taskId))).toBe(0)
    expect(denied(await ivan.client.rpc('update_my_task', { p_task: taskId, p_status: 'done' }))).toBe(true)
    expect((await dan.client.rpc('update_my_task', { p_task: taskId, p_status: 'done' })).error).toBeNull()
    expect(((await carol.client.from('task_assignees').select('status').eq('task_id', taskId).single()).data as any).status).toBe('done')
    expect(denied(await carol.client.rpc('create_practice_task', { p_rehearsal: past, p_title: 'ok' }))).toBe(false)
  })
  it('another church sees and changes nothing', async () => {
    const judy = await login('judy')
    for (const t of ['rehearsals', 'rehearsal_participants', 'attendance_records', 'tasks', 'rehearsal_notes']) expect(rows(await judy.client.from(t).select('*').eq('organisation_id', w.orgA)), t).toBe(0)
    expect(denied(await judy.client.rpc('mark_all_present', { p_rehearsal: past }))).toBe(true)
    expect(denied(await judy.client.rpc('repeat_rehearsal', { p_rehearsal: past, p_weeks: 1 }))).toBe(true)
  })
})
