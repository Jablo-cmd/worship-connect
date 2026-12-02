// NET-API-*: the church network through the real API with real JWTs. Builds its own churches with dedicated users
// (sam, vince, wendy = head office; tariq, quentin = Boksburg; uma = Vaal; priya = unrelated), so the shared fixtures are untouched.
// SQL-level coverage (every rule, with deliberate-breakage checks) is in supabase/tests/database/005_church_network.test.sql.
import { describe, it, expect, beforeAll } from 'vitest'
import { login, rows, denied, adminClient } from '../helpers/clients'

const runId = Math.random().toString(36).slice(2, 8)
let hq = '', bok = '', vaal = '', other = ''
let tokenBok = '', tokenVaal = ''

const must = <T>(r: { data: T; error: { message: string } | null }, what: string): T => { if (r.error) throw new Error(`${what}: ${r.error.message}`); return r.data }
const mk = async (who: string, name: string, slug: string) =>
  must((await (await login(who)).client.rpc('create_organisation', { p_name: name, p_slug: `${slug}-${runId}`, p_timezone: 'Africa/Johannesburg', p_country_code: 'ZA' })), name) as string
async function join(owner: string, org: string, who: string, role: string) {
  const o = await login(owner)
  const roles = must(await o.client.from('roles').select('id,system_key'), 'roles') as { id: string; system_key: string }[]
  const inv = must(await o.client.rpc('create_invitation', { p_org: org, p_email: `${who}@wc-test.example`, p_role: roles.find((r) => r.system_key === role)!.id, p_scope_type: 'organisation', p_scope_id: null, p_team_ids: [] }), `invite ${who}`) as { token: string }[]
  must(await (await login(who)).client.rpc('accept_invitation', { p_token: inv[0].token }), `accept ${who}`)
}

describe('NET-API: the head office and its branches', () => {
  beforeAll(async () => {
    hq = await mk('sam', 'FD Bedford View', 'fd-bedford'); bok = await mk('tariq', 'FD Boksburg', 'fd-boksburg'); vaal = await mk('uma', 'FD Vaal', 'fd-vaal'); other = await mk('priya', 'Unrelated', 'fd-other')
    await join('sam', hq, 'vince', 'pastor'); await join('sam', hq, 'wendy', 'member'); await join('tariq', bok, 'quentin', 'pastor')
    const tariq = await login('tariq')
    const c = must(await tariq.client.from('home_cells').insert({ organisation_id: bok, name: 'Bok Cell', area: 'Boksburg', approx_lat: -26.21, approx_lng: 28.26 }).select('id').single(), 'cell') as { id: string }
    expect(c.id).toBeTruthy()
  }, 90_000)

  it('only the Owner can create a network or invite a branch', async () => {
    const [sam, vince, wendy] = [await login('sam'), await login('vince'), await login('wendy')]
    expect((await wendy.client.rpc('create_church_group', { p_org: hq, p_name: 'X' })).error).not.toBeNull()
    expect((await vince.client.rpc('create_church_group', { p_org: hq, p_name: 'X' })).error).not.toBeNull()
    expect((await sam.client.rpc('create_church_group', { p_org: hq, p_name: 'Fellowship Divine Ministries' })).error).toBeNull()
    expect((await vince.client.rpc('create_branch_invitation', { p_org: hq, p_label: 'Nope' })).error).not.toBeNull()
    tokenBok = must(await sam.client.rpc('create_branch_invitation', { p_org: hq, p_label: 'Boksburg' }), 'inv bok')[0].token
    tokenVaal = must(await sam.client.rpc('create_branch_invitation', { p_org: hq, p_label: 'Vaal' }), 'inv vaal')[0].token
    expect(tokenBok).toMatch(/^[0-9a-f]{64}$/)
    expect((await sam.client.from('branch_invitations').select('token_hash')).error).not.toBeNull()          // the hash is never readable
    expect(rows(await vince.client.from('branch_invitations').select('id').eq('organisation_id', hq))).toBe(0)
  })

  it('a branch joins only when its own Owner enters a valid, unused code', async () => {
    const [tariq, quentin, uma, priya] = [await login('tariq'), await login('quentin'), await login('uma'), await login('priya')]
    expect((await quentin.client.rpc('accept_branch_invitation', { p_org: bok, p_token: tokenBok })).error).not.toBeNull()       // pastor: no consent power
    expect((await tariq.client.rpc('accept_branch_invitation', { p_org: bok, p_token: 'wrong' })).error).not.toBeNull()
    expect((await priya.client.rpc('accept_branch_invitation', { p_org: bok, p_token: tokenBok })).error).not.toBeNull()          // not their church
    expect((await tariq.client.rpc('accept_branch_invitation', { p_org: bok, p_token: tokenBok })).error).toBeNull()
    expect((await uma.client.rpc('accept_branch_invitation', { p_org: vaal, p_token: tokenBok })).error).not.toBeNull()          // single use
    expect((await uma.client.rpc('accept_branch_invitation', { p_org: vaal, p_token: tokenVaal })).error).toBeNull()
  })

  it('the head office pastor sees every church, its members, cells and live light, and nothing else of theirs', async () => {
    const [vince, quentin] = [await login('vince'), await login('quentin')]
    expect((await quentin.client.rpc('set_live_status', { p_org: bok, p_live: true, p_title: 'Sunday Service', p_hours: 3 })).error).toBeNull()
    const ov = (await vince.client.rpc('network_overview', { p_org: hq })).data as any[]
    expect(ov.map((r) => r.church_name)).toEqual(['FD Bedford View', 'FD Boksburg', 'FD Vaal'])
    expect(ov.find((r) => r.church_name === 'FD Boksburg')).toMatchObject({ members: 2, cells_active: 1, is_live: true, live_title: 'Sunday Service' })
    expect(ov.filter((r) => r.is_live).length).toBe(1)
    const cells = (await vince.client.rpc('network_cells', { p_org: hq })).data as any[]
    expect(cells.map((c) => c.name)).toContain('Bok Cell')
    expect(Object.keys(cells[0]).some((k) => /leader|email|phone|contact|display/i.test(k))).toBe(false)
    // tenant isolation is unchanged: no direct reads of a branch's tables
    for (const t of ['memberships', 'home_cells', 'organisation_settings']) expect(rows(await vince.client.from(t).select('*').eq('organisation_id', bok)), t).toBe(0)
  })

  it('nobody else can read the network, and a plain member cannot switch a church live', async () => {
    const [tariq, quentin, wendy, priya, uma] = [await login('tariq'), await login('quentin'), await login('wendy'), await login('priya'), await login('uma')]
    for (const [who, org] of [[tariq, bok], [quentin, bok], [uma, vaal], [wendy, hq], [priya, hq], [priya, other]] as const)
      expect(denied(await who.client.rpc('network_overview', { p_org: org }))).toBe(true)
    expect(denied(await wendy.client.rpc('set_live_status', { p_org: hq, p_live: true }))).toBe(true)
    expect(denied(await quentin.client.rpc('set_live_status', { p_org: hq, p_live: true }))).toBe(true)
    expect((await (await login('vince')).client.rpc('network_cells', { p_org: hq, p_branch: other })).error).not.toBeNull()
  })

  it('leaving ends the head office view at once; the light goes out when ended', async () => {
    const [vince, quentin, tariq, sam] = [await login('vince'), await login('quentin'), await login('tariq'), await login('sam')]
    expect((await quentin.client.rpc('set_live_status', { p_org: bok, p_live: false })).error).toBeNull()
    expect(((await vince.client.rpc('network_overview', { p_org: hq })).data as any[]).filter((r) => r.is_live).length).toBe(0)
    expect((await quentin.client.rpc('leave_church_group', { p_org: bok })).error).not.toBeNull()
    expect((await tariq.client.rpc('leave_church_group', { p_org: bok })).error).toBeNull()
    expect(((await vince.client.rpc('network_overview', { p_org: hq })).data as any[]).map((r) => r.church_name)).toEqual(['FD Bedford View', 'FD Vaal'])
    expect((await sam.client.rpc('leave_church_group', { p_org: hq })).error).not.toBeNull()                    // still has a branch
    expect((await sam.client.rpc('remove_branch', { p_org: hq, p_branch: vaal })).error).toBeNull()
    expect((await sam.client.rpc('leave_church_group', { p_org: hq })).error).toBeNull()
    const admin = adminClient()
    if (admin) expect(rows(await admin.from('audit_events').select('id').eq('organisation_id', hq).like('action', 'network.%'))).toBeGreaterThanOrEqual(5)
  })
})
