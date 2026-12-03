// PLAT-*: only platform administrators add churches; the new Owner claims the church with a one-time link (M-060).
import { describe, it, expect, beforeAll } from 'vitest'
import { login, anon, adminClient, rows } from '../helpers/clients'

const runId = Math.random().toString(36).slice(2, 8)
const must = <T>(r: { data: T; error: { message: string } | null }, what: string): T => { if (r.error) throw new Error(`${what}: ${r.error.message}`); return r.data }
let org = '', token = ''

describe('PLAT: platform administrators add churches', () => {
  beforeAll(async () => {
    const admin = adminClient(); if (!admin) throw new Error('SUPABASE_SERVICE_ROLE_KEY is required')
    must(await admin.rpc('grant_platform_admin', { p_person: (await login('pablo')).uid, p_role: 'admin' }), 'grant pablo')
    must(await admin.rpc('grant_platform_admin', { p_person: (await login('sophie')).uid, p_role: 'support' }), 'grant sophie')
  })

  it('ordinary people cannot add a church, list churches or tell they are an administrator', async () => {
    const alice = await login('alice')
    const args = { p_name: 'Nope', p_slug: `nope-${runId}`, p_timezone: 'UTC', p_owner_email: 'x@example.com' }
    expect((await alice.client.rpc('platform_create_church', args)).error).not.toBeNull()
    expect((await alice.client.rpc('platform_list_churches')).error).not.toBeNull()
    expect((await alice.client.rpc('create_organisation', { p_name: 'Old', p_slug: `old-${runId}`, p_timezone: 'UTC' })).error).not.toBeNull()   // the self-service path is gone
    expect((await alice.client.rpc('is_platform_admin')).data).toBe(false)
    expect((await anon().rpc('claim_church', { p_token: 'x' })).error).not.toBeNull()
  })
  it('the service-role operator tools are not callable by a signed-in user', async () => {
    const alice = await login('alice')
    expect((await alice.client.rpc('grant_platform_admin', { p_person: alice.uid, p_role: 'superadmin' })).error).not.toBeNull()
    expect((await alice.client.rpc('create_organisation_for', { p_owner: alice.uid, p_name: 'x', p_slug: `xx-${runId}`, p_timezone: 'UTC' })).error).not.toBeNull()
    expect((await alice.client.rpc('is_platform_admin')).data).toBe(false)
  })
  it('a support-level platform user can see they are staff but cannot add a church', async () => {
    const sophie = await login('sophie')
    expect((await sophie.client.rpc('is_platform_admin')).data).toBe(true)
    expect((await sophie.client.rpc('platform_create_church', { p_name: 'S', p_slug: `s-${runId}`, p_timezone: 'UTC', p_owner_email: 'o@example.com' })).error).not.toBeNull()
  })
  it('an administrator adds a church and gets a one-time owner link', async () => {
    const pablo = await login('pablo')
    const r = must(await pablo.client.rpc('platform_create_church', { p_name: 'Claim Church', p_slug: `claim-${runId}`, p_timezone: 'UTC', p_owner_email: 'Owner@Example.com' }), 'create') as { organisation_id: string; token: string }[]
    org = r[0].organisation_id; token = r[0].token
    expect(token).toMatch(/^[0-9a-f]{64}$/)
    expect(rows(await pablo.client.from('memberships').select('id').eq('organisation_id', org))).toBe(0)       // the administrator is NOT a member of the church
    const list = must(await pablo.client.rpc('platform_list_churches'), 'list') as { organisation_id: string; has_owner: boolean; claim_email: string }[]
    expect(list.find((c) => c.organisation_id === org)).toMatchObject({ has_owner: false, claim_email: 'owner@example.com' })
    expect((await pablo.client.rpc('platform_create_church', { p_name: 'Dup', p_slug: `claim-${runId}`, p_timezone: 'UTC', p_owner_email: 'o@example.com' })).error).not.toBeNull()
    expect((await pablo.client.rpc('platform_create_church', { p_name: 'Bad', p_slug: `bad-${runId}`, p_timezone: 'UTC', p_owner_email: 'no-at-sign' })).error).not.toBeNull()
  })
  it('the claim link makes the person the Owner exactly once; wrong or reused links fail alike', async () => {
    const [tom, uma] = [await login('tom'), await login('ursula')]
    expect((await tom.client.rpc('claim_church', { p_token: 'f'.repeat(64) })).error).not.toBeNull()
    expect(rows(await tom.client.from('organisations').select('id').eq('id', org))).toBe(0)
    expect((await tom.client.rpc('claim_church', { p_token: token })).error).toBeNull()
    const mine = must(await tom.client.from('membership_role_assignments').select('role_id,roles(system_key)').eq('organisation_id', org).is('revoked_at', null), 'roles') as any[]
    expect(mine.map((a) => a.roles.system_key)).toContain('owner')
    expect((await uma.client.rpc('claim_church', { p_token: token })).error).not.toBeNull()                  // already used
    expect(rows(await uma.client.from('organisations').select('id').eq('id', org))).toBe(0)
  })
  it('a lost link can be replaced only while the church has no Owner', async () => {
    const pablo = await login('pablo')
    expect((await pablo.client.rpc('platform_reissue_claim', { p_org: org, p_owner_email: 'owner@example.com' })).error).not.toBeNull()   // already has an Owner
    const r = must(await pablo.client.rpc('platform_create_church', { p_name: 'Lost Link', p_slug: `lost-${runId}`, p_timezone: 'UTC', p_owner_email: 'o@example.com' }), 'create') as { organisation_id: string; token: string }[]
    const again = must(await pablo.client.rpc('platform_reissue_claim', { p_org: r[0].organisation_id, p_owner_email: 'o@example.com' }), 'reissue') as { token: string }[]
    expect((await (await login('ursula')).client.rpc('claim_church', { p_token: r[0].token })).error).not.toBeNull()   // the old link is dead
    expect((await (await login('ursula')).client.rpc('claim_church', { p_token: again[0].token })).error).toBeNull()
  })
})
