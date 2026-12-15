// NOTIF-API-*: in-app notifications through the real API with real JWTs. SQL-level rules: supabase/tests/database/014_notifications.test.sql.
import { describe, it, expect, inject, beforeAll, afterAll } from 'vitest'
import { login, rows, bandDirectorFor } from '../helpers/clients'

const w = inject('world')
const planner = bandDirectorFor(w)
beforeAll(() => planner.grant())
afterAll(() => planner.revoke())
const at = (h: number) => new Date(Date.now() + h * 3600000).toISOString()
const must = <T>(r: { data: T; error: { message: string } | null }, what: string): T => { if (r.error) throw new Error(`${what}: ${r.error.message}`); return r.data }
let rid = ''

describe('NOTIF-API: delivery, visibility, tenant isolation', () => {
  it('create_rehearsal invites the team atomically and notifies invitees (not the actor)', async () => {
    const [carol, dan] = [await login('carol'), await login('dan')]
    const before = rows(await dan.client.from('notifications').select('id'))
    const out = must(await carol.client.rpc('create_rehearsal', { p_org: w.orgA, p_team: w.ids.team1, p_service: null, p_title: `Notify ${w.runId}`, p_starts: at(72), p_ends: at(74), p_audience: 'team' }), 'create') as { rehearsal_id: string; invited: number }[]
    rid = out[0].rehearsal_id
    expect(out[0].invited).toBeGreaterThan(0)
    expect(rows(await dan.client.from('notifications').select('id'))).toBe(before + 1)
    expect(rows(await carol.client.from('notifications').select('id').eq('rehearsal_id', rid))).toBe(0)
  })

  it('a member sees only their own notifications; others and other organisations see none of them', async () => {
    const [dan, ivan, heidi] = [await login('dan'), await login('ivan'), await login('heidi')]
    const mine = must(await dan.client.from('notifications').select('id,recipient_membership_id,read_at').eq('rehearsal_id', rid), 'mine') as { id: string; recipient_membership_id: string }[]
    expect(mine.length).toBe(1)
    expect(rows(await ivan.client.from('notifications').select('id').eq('id', mine[0].id))).toBe(0)
    expect(rows(await heidi.client.from('notifications').select('id').eq('id', mine[0].id))).toBe(0)
  })

  it('clients cannot write notifications, and cannot read others\' via mark-read', async () => {
    const [dan, ivan] = [await login('dan'), await login('ivan')]
    const id = (must(await dan.client.from('notifications').select('id').eq('rehearsal_id', rid), 'id') as { id: string }[])[0].id
    expect((await dan.client.from('notifications').insert({ organisation_id: w.orgA, recipient_membership_id: w.mem.dan.A, kind: 'announcement', title: 'x', dedupe_key: 'x' })).error).not.toBeNull()
    expect(rows(await dan.client.from('notifications').update({ title: 'hacked' }).eq('id', id).select('id'))).toBe(0)
    expect((await ivan.client.rpc('mark_notification_read', { p_notification: id })).error).not.toBeNull()
  })

  it('mark one read, then mark all read', async () => {
    const dan = await login('dan')
    const id = (must(await dan.client.from('notifications').select('id').eq('rehearsal_id', rid), 'id') as { id: string }[])[0].id
    expect((await dan.client.rpc('mark_notification_read', { p_notification: id })).error).toBeNull()
    expect(rows(await dan.client.from('notifications').select('id').eq('id', id).is('read_at', null))).toBe(0)
    expect((await dan.client.rpc('mark_all_notifications_read', { p_org: w.orgA })).error).toBeNull()
    expect(rows(await dan.client.from('notifications').select('id').eq('organisation_id', w.orgA).is('read_at', null))).toBe(0)
  })

  it('a time change notifies the invitee and flags reconfirmation', async () => {
    const [carol, dan] = [await login('carol'), await login('dan')]
    const part = (must(await dan.client.from('rehearsal_participants').select('id').eq('rehearsal_id', rid), 'p') as { id: string }[])[0].id
    expect((await dan.client.rpc('rsvp_rehearsal', { p_participant: part, p_status: 'accepted' })).error).toBeNull()
    expect((await carol.client.from('rehearsals').update({ starts_at: at(96), ends_at: at(98) }).eq('id', rid)).error).toBeNull()
    expect(rows(await dan.client.from('notifications').select('id').eq('rehearsal_id', rid).eq('kind', 'rehearsal_time_changed'))).toBe(1)
    expect(rows(await dan.client.from('rehearsal_participants').select('id').eq('id', part).eq('needs_reconfirmation', true))).toBe(1)
  })
})
