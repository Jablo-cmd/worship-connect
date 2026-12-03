// NUM-API-* / MUS-API-*: department letters on member numbers (M-061) and the musicians of a song in a service.
import { describe, it, expect, inject } from 'vitest'
import { login, rows, denied, adminClient } from '../helpers/clients'

const w = inject('world')
const must = <T>(r: { data: T; error: { message: string } | null }, what: string): T => { if (r.error) throw new Error(`${what}: ${r.error.message}`); return r.data }
type N = { membership_id: string; display_number: string; department_name: string | null }

describe('NUM-API: member numbers carry the department letters', () => {
  it('a department code is 1 to 3 capital letters', async () => {
    const alice = await login('alice')
    for (const bad of ['m', 'ABCD', 'A1', ' ']) expect((await alice.client.from('departments').update({ code: bad }).eq('id', w.ids.deptMusic).select()).error, bad).not.toBeNull()
    expect((await alice.client.from('departments').update({ code: 'M' }).eq('id', w.ids.deptMusic).select()).error).toBeNull()
  })
  it('people on a team of that department show the letters in front of their oracle number; the stored number is unchanged', async () => {
    const [alice, dan] = [await login('alice'), await login('dan')]
    const all = must(await alice.client.rpc('member_display_numbers', { p_org: w.orgA }), 'numbers') as N[]
    const d = all.find((n) => n.membership_id === w.mem.dan.A)!
    const raw = (must(await alice.client.from('member_numbers').select('oracle_number').eq('membership_id', w.mem.dan.A).single(), 'raw') as { oracle_number: string }).oracle_number
    expect(d.display_number).toBe(`M${raw}`)
    expect(d.department_name).toBe('North Music')
    const bob = all.find((n) => n.membership_id === w.mem.bob.A)!
    expect(bob.display_number).toMatch(/^[1-9][0-9]{4}$/)                       // not on a department team: plain number
    const mine = must(await dan.client.rpc('member_display_numbers', { p_org: w.orgA }), 'dan numbers') as N[]
    expect(mine.map((n) => n.membership_id)).toEqual([w.mem.dan.A])             // an ordinary member sees only their own
  })
  it('a stranger gets nothing for another church', async () => {
    const judy = await login('judy')
    expect(rows(await judy.client.rpc('member_display_numbers', { p_org: w.orgA }))).toBe(0)
  })
})

describe('MUS-API: musicians of a song in a service', () => {
  it('a planner lists who plays what; members cannot read or change it; removal works', async () => {
    const [alice, dan] = [await login('alice'), await login('dan')]
    const admin = adminClient()!
    const song = must(await alice.client.from('songs').insert({ organisation_id: w.orgA, title: `Musicians ${w.runId}`, default_key: 'D', default_time_signature: '4/4' }).select('id').single(), 'song') as { id: string }
    const when = new Date(Date.now() + 12 * 86400000)
    const svc = (must(await alice.client.from('services').insert({ organisation_id: w.orgA, title: `Mus ${w.runId}`, starts_at: when.toISOString(), ends_at: new Date(when.getTime() + 7200000).toISOString() }).select('id').single(), 'svc') as { id: string }).id
    const item = must(await alice.client.rpc('add_song_to_service', { p_service: svc, p_song: song.id }), 'add') as string
    const ss = (must(await alice.client.from('service_songs').select('id').eq('programme_item_id', item).single(), 'ss') as { id: string }).id
    const pos = must(await admin.from('positions').insert({ organisation_id: w.orgA, name: `Piano ${w.runId}`, category: 'instrument' }).select('id').single(), 'pos') as { id: string }
    const row = { organisation_id: w.orgA, service_id: svc, service_song_id: ss, membership_id: w.mem.dan.A!, position_id: pos.id }
    expect((await dan.client.from('service_song_musicians').insert(row)).error).not.toBeNull()
    const ins = must(await alice.client.from('service_song_musicians').insert(row).select('id').single(), 'insert') as { id: string }
    expect((await alice.client.from('service_song_musicians').insert(row)).error).not.toBeNull()          // the same person on the same instrument twice
    expect(rows(await dan.client.from('service_song_musicians').select('id').eq('service_id', svc))).toBe(0)
    expect(denied(await dan.client.from('service_song_musicians').delete().eq('id', ins.id).select('id'))).toBe(true)
    expect(rows(await alice.client.from('service_song_musicians').select('id').eq('service_id', svc))).toBe(1)
    expect(rows(await alice.client.from('service_song_musicians').delete().eq('id', ins.id).select('id'))).toBe(1)
  })
})
