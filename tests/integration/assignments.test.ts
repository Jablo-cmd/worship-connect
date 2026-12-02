// ASG-API-*: assignments through the real API with real JWTs: invitations, replies, private reasons, conflicts, team-scoped authority.
// SQL-level coverage (every rule, with deliberate-breakage checks) is in supabase/tests/database/007_assignments.test.sql.
import { describe, it, expect, inject } from 'vitest'
import { login, rows, denied } from '../helpers/clients'

const w = inject('world')
const day = (n: number, h = 7) => { const d = new Date(); d.setUTCHours(h, 0, 0, 0); d.setUTCDate(d.getUTCDate() + n); return d }
const must = <T>(r: { data: T; error: { message: string } | null }, what: string): T => { if (r.error) throw new Error(`${what}: ${r.error.message}`); return r.data }
let svc = '', svc2 = '', keys = '', vocal = '', danSlot = ''

describe('ASG-API: building a roster and inviting people', () => {
  it('the owner loads positions, creates and publishes a service, and adds an empty slot and a filled slot', async () => {
    const alice = await login('alice')
    must(await alice.client.rpc('seed_standard_positions', { p_org: w.orgA }), 'seed')
    const pos = must(await alice.client.from('positions').select('id,name').eq('organisation_id', w.orgA), 'positions') as { id: string; name: string }[]
    keys = pos.find((p) => p.name === 'Keys')!.id; vocal = pos.find((p) => p.name === 'Lead vocal')!.id
    svc = (must(await alice.client.from('services').insert({ organisation_id: w.orgA, title: `Roster ${w.runId}`, starts_at: day(21).toISOString(), ends_at: day(21, 9).toISOString() }).select('id').single(), 'svc') as { id: string }).id
    svc2 = (must(await alice.client.from('services').insert({ organisation_id: w.orgA, title: `Overlap ${w.runId}`, starts_at: day(21, 8).toISOString(), ends_at: day(21, 10).toISOString() }).select('id').single(), 'svc2') as { id: string }).id
    expect(((await alice.client.rpc('add_assignment', { p_service: svc, p_position: vocal })).data as any).ok).toBe(true)
    const r = (await alice.client.rpc('add_assignment', { p_service: svc, p_position: keys, p_membership: w.mem.dan.A })).data as any
    expect(r.ok).toBe(true); danSlot = r.id
    expect(must(await alice.client.rpc('publish_service', { p_service: svc }), 'publish')).toBe(1)
  })

  it('a person cannot see their slot until invited, then sees only their own', async () => {
    const [alice, dan] = [await login('alice'), await login('dan')]
    expect(rows(await dan.client.from('service_assignments').select('id').eq('service_id', svc))).toBe(0)
    expect(must(await alice.client.rpc('send_invitations', { p_service: svc }), 'invite')).toBe(1)
    const mine = (await dan.client.from('service_assignments').select('id,response_status').eq('service_id', svc)).data as any[]
    expect(mine.length).toBe(1); expect(mine[0].response_status).toBe('pending')
    const sched = (await dan.client.rpc('my_schedule', { p_org: w.orgA })).data as any[]
    expect(sched.some((r) => r.service_id === svc && r.position_name === 'Keys')).toBe(true)
  })

  it('invitations cannot be sent for a draft service; members cannot assign or invite', async () => {
    const [alice, dan] = [await login('alice'), await login('dan')]
    expect(denied(await alice.client.rpc('send_invitations', { p_service: svc2 }))).toBe(true)
    expect(denied(await dan.client.rpc('add_assignment', { p_service: svc, p_position: keys }))).toBe(true)
    expect(denied(await dan.client.rpc('send_invitations', { p_service: svc }))).toBe(true)
  })
})

describe('ASG-API: replies and private reasons', () => {
  it('a decline carries a private reason the planner can read and other members cannot', async () => {
    const [alice, dan, ivan] = [await login('alice'), await login('dan'), await login('ivan')]
    expect((await dan.client.rpc('respond_to_assignment', { p_assignment: danSlot, p_status: 'pending' })).error).not.toBeNull()
    expect((await dan.client.rpc('respond_to_assignment', { p_assignment: danSlot, p_status: 'declined', p_reason: 'Family wedding' })).error).toBeNull()
    expect(((await alice.client.from('service_assignments').select('response_status').eq('id', danSlot).single()).data as any).response_status).toBe('declined')
    expect(((await alice.client.from('service_assignment_private').select('decline_reason').eq('assignment_id', danSlot).single()).data as any).decline_reason).toBe('Family wedding')
    expect(rows(await ivan.client.from('service_assignment_private').select('*'))).toBe(0)
    expect(denied(await ivan.client.rpc('respond_to_assignment', { p_assignment: danSlot, p_status: 'accepted' }))).toBe(true)
  })
  it('a leader can answer for someone, and the row says so', async () => {
    const alice = await login('alice')
    expect((await alice.client.rpc('respond_to_assignment', { p_assignment: danSlot, p_status: 'tentative' })).error).toBeNull()
    const r = (await alice.client.from('service_assignments').select('response_status,responded_by_membership_id').eq('id', danSlot).single()).data as any
    expect(r.response_status).toBe('tentative'); expect(r.responded_by_membership_id).toBe(w.mem.alice.A)
  })
})

describe('ASG-API: conflicts and availability', () => {
  it('placing someone on an overlapping service is refused until a leader acknowledges it', async () => {
    const alice = await login('alice')
    const r1 = (await alice.client.rpc('add_assignment', { p_service: svc2, p_position: keys, p_membership: w.mem.dan.A })).data as any
    expect(r1.ok).toBe(false); expect(r1.conflicts[0].type).toBe('double_booked')
    expect(rows(await alice.client.from('service_assignments').select('id').eq('service_id', svc2))).toBe(0)
    const r2 = (await alice.client.rpc('add_assignment', { p_service: svc2, p_position: keys, p_membership: w.mem.dan.A, p_acknowledge: true })).data as any
    expect(r2.ok).toBe(true)
    expect(((await alice.client.from('service_assignments').select('conflict_acknowledged_at').eq('id', r2.id).single()).data as any).conflict_acknowledged_at).not.toBeNull()
  })
  it('unavailable dates are private to the person and the people who schedule them', async () => {
    const [alice, ivan, dan] = [await login('alice'), await login('ivan'), await login('dan')]
    const d = day(21).toISOString().slice(0, 10)
    expect((await ivan.client.from('member_unavailability').insert({ organisation_id: w.orgA, membership_id: w.mem.ivan.A, starts_on: d, ends_on: d })).error).toBeNull()
    expect((await ivan.client.from('member_unavailability').insert({ organisation_id: w.orgA, membership_id: w.mem.dan.A, starts_on: d, ends_on: d })).error).not.toBeNull()
    expect(rows(await dan.client.from('member_unavailability').select('id').eq('membership_id', w.mem.ivan.A!))).toBe(0)
    const r = (await alice.client.rpc('add_assignment', { p_service: svc, p_position: vocal, p_membership: w.mem.ivan.A })).data as any
    expect(r.ok).toBe(false); expect(r.conflicts.map((c: any) => c.type)).toContain('unavailable')
  })
})

describe('ASG-API: team leaders and isolation', () => {
  it('a team leader fills only their own team\'s slots', async () => {
    const [alice, carol] = [await login('alice'), await login('carol')]          // carol leads Team 1
    const t1 = (await alice.client.rpc('add_assignment', { p_service: svc, p_position: keys, p_team: w.ids.team1 })).data as any
    const t2 = (await alice.client.rpc('add_assignment', { p_service: svc, p_position: keys, p_team: w.ids.team2 })).data as any
    expect(t1.ok && t2.ok).toBe(true)
    const seen = (await carol.client.from('service_assignments').select('id,team_id').eq('service_id', svc)).data as any[]
    expect(seen.map((s) => s.id)).toEqual([t1.id])
    expect(((await carol.client.rpc('fill_assignment', { p_assignment: t1.id, p_membership: w.mem.dora.A })).data as any).ok).toBe(true)
    expect(denied(await carol.client.rpc('fill_assignment', { p_assignment: t2.id, p_membership: w.mem.dora.A }))).toBe(true)
    expect(denied(await carol.client.rpc('add_assignment', { p_service: svc, p_position: keys }))).toBe(true)
  })
  it('another church sees and changes nothing', async () => {
    const judy = await login('judy')
    for (const t of ['service_assignments', 'service_assignment_private', 'member_unavailability']) expect(rows(await judy.client.from(t).select('*').eq('organisation_id', w.orgA)), t).toBe(0)
    expect(denied(await judy.client.rpc('add_assignment', { p_service: svc, p_position: keys }))).toBe(true)
    expect(denied(await judy.client.rpc('service_roster', { p_service: svc }))).toBe(true)
    expect(denied(await judy.client.rpc('send_invitations', { p_service: svc }))).toBe(true)
  })
})
