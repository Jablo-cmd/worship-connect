// CEL-API-*: home cells through the real API with real JWTs: the pastor's view, leader powers, privacy rounding, tenant isolation.
// SQL-level coverage (including summary and trend arithmetic) is in supabase/tests/database/004_home_cells.test.sql.
import { describe, it, expect, inject } from 'vitest'
import { login, rows, denied } from '../helpers/clients'

const w = inject('world')
const names = { a: `Cell A ${w.runId}`, b: `Cell B ${w.runId}` }
let cellA = '', cellB = ''
const today = new Date().toISOString().slice(0, 10)

describe('CEL-API: creating and viewing cells', () => {
  it('the owner (cells.manage) creates cells; locations are stored rounded to two decimals', async () => {
    const alice = await login('alice')
    const a = await alice.client.from('home_cells').insert({ organisation_id: w.orgA, name: names.a, area: 'Northside', approx_lat: -26.204567, approx_lng: 28.045678 }).select('id,approx_lat,approx_lng').single()
    expect(a.error).toBeNull()
    expect(Number((a.data as any).approx_lat)).toBe(-26.2); expect(Number((a.data as any).approx_lng)).toBe(28.05)
    cellA = (a.data as any).id
    const b = await alice.client.from('home_cells').insert({ organisation_id: w.orgA, name: names.b, area: 'Eastside', parent_cell_id: cellA }).select('id').single()
    expect(b.error).toBeNull(); cellB = (b.data as any).id
  })
  it('an ordinary member cannot create cells and sees none', async () => {
    const dan = await login('dan')
    expect((await dan.client.from('home_cells').insert({ organisation_id: w.orgA, name: 'Rogue' })).error).not.toBeNull()
    expect(rows(await dan.client.from('home_cells').select('id').eq('organisation_id', w.orgA))).toBe(0)
    expect(denied(await dan.client.rpc('home_cell_overview', { p_org: w.orgA }))).toBe(true)
    expect(((await dan.client.rpc('my_cell_access', { p_org: w.orgA })).data as any[])[0]).toMatchObject({ can_view: false, can_manage: false, my_cell_id: null })
  })
  it("the owner's overview, summary and trend reflect the new cells", async () => {
    const alice = await login('alice')
    const ov = (await alice.client.rpc('home_cell_overview', { p_org: w.orgA })).data as any[]
    expect(ov.map((r) => r.name)).toEqual(expect.arrayContaining([names.a, names.b]))
    expect(ov.find((r) => r.name === names.b).parent_name).toBe(names.a)
    const s = ((await alice.client.rpc('home_cell_summary', { p_org: w.orgA })).data as any[])[0]
    expect(s.active_cells).toBeGreaterThanOrEqual(2); expect(s.multiplied_12m).toBeGreaterThanOrEqual(1)
    expect(rows(await alice.client.rpc('home_cell_trend', { p_org: w.orgA, p_months: 6 }))).toBe(6)
  })
})

describe('CEL-API: a cell leader', () => {
  it('is appointed by the owner, then sees only their own cell and can report', async () => {
    const [alice, dan] = [await login('alice'), await login('dan')]
    expect((await alice.client.from('home_cell_members').insert({ organisation_id: w.orgA, cell_id: cellA, membership_id: w.mem.dan.A, role: 'leader' })).error).toBeNull()
    const mine = await dan.client.from('home_cells').select('id').eq('organisation_id', w.orgA)
    expect((mine.data as any[]).map((r) => r.id)).toEqual([cellA])
    expect(((await dan.client.rpc('my_cell_access', { p_org: w.orgA })).data as any[])[0].my_cell_id).toBe(cellA)
    expect((await dan.client.from('home_cell_meetings').insert({ organisation_id: w.orgA, cell_id: cellA, met_on: today, attendance: 9, visitors: 2 })).error).toBeNull()
    expect((await dan.client.from('home_cell_meetings').insert({ organisation_id: w.orgA, cell_id: cellA, met_on: today, attendance: 1 })).error).not.toBeNull()   // one report a day
    expect((await dan.client.from('home_cell_meetings').insert({ organisation_id: w.orgA, cell_id: cellB, met_on: today, attendance: 3 })).error).not.toBeNull()   // not his cell
  })
  it('can add members but cannot appoint leaders, promote, or see the church-wide numbers', async () => {
    const dan = await login('dan')
    expect((await dan.client.from('home_cell_members').insert({ organisation_id: w.orgA, cell_id: cellA, membership_id: w.mem.nora.A, role: 'member' })).error).toBeNull()
    expect((await dan.client.from('home_cell_members').insert({ organisation_id: w.orgA, cell_id: cellA, membership_id: w.mem.ivan.A, role: 'leader' })).error).not.toBeNull()
    expect((await dan.client.from('home_cell_members').update({ role: 'leader' }).eq('membership_id', w.mem.nora.A!).select()).error).not.toBeNull()
    expect(denied(await dan.client.rpc('home_cell_summary', { p_org: w.orgA }))).toBe(true)
  })
  it('belonging to a cell does not put anyone behind the department MFA gate', async () => {
    const nora = await login('nora')                     // password session only, now a member of cell A
    expect(rows(await nora.client.from('home_cells').select('id').eq('organisation_id', w.orgA))).toBe(1)
    expect(rows(await nora.client.from('organisations').select('id').eq('id', w.orgA))).toBe(1)
  })
})

describe('CEL-API: tenant isolation', () => {
  it("another church's owner sees nothing of church A's cells and cannot write into them", async () => {
    const judy = await login('judy')
    expect(rows(await judy.client.from('home_cells').select('id').eq('organisation_id', w.orgA))).toBe(0)
    expect(denied(await judy.client.rpc('home_cell_overview', { p_org: w.orgA }))).toBe(true)
    expect((await judy.client.from('home_cells').insert({ organisation_id: w.orgA, name: 'Cross' })).error).not.toBeNull()
    expect((await judy.client.from('home_cell_meetings').insert({ organisation_id: w.orgA, cell_id: cellA, met_on: today, attendance: 1 })).error).not.toBeNull()
  })
})
