// MFA-API-*: department members must hold a verified authenticator-app factor (aal2); ordinary members never do.
// This drives the REAL Auth service: password sessions, TOTP enrolment and verification, and PostgREST with the resulting JWTs.
// The gate itself is also covered at SQL level in supabase/tests/database/003_oracle_departments_mfa.test.sql.
// NOTE: needs [auth.mfa.totp] enabled (supabase/config.toml) and the service-role key (to clear leftover factors).
import { describe, it, expect, beforeAll } from 'vitest'
import { login, adminClient, rows } from '../helpers/clients'
import { totp } from '../helpers/totp'

type WS = { organisation_id: string; slug: string; my_status: string; mfa_required: boolean; mfa_satisfied: boolean }
const runId = Math.random().toString(36).slice(2, 8)
let org = '', dept = '', team = ''

const must = <T>(r: { data: T; error: { message: string } | null }, what: string): T => { if (r.error) throw new Error(`${what}: ${r.error.message}`); return r.data }
const mine = async (a: Awaited<ReturnType<typeof login>>) =>
  ((await a.client.rpc('my_workspaces')).data as WS[]).find((w) => w.organisation_id === org)!

describe('MFA-API: department members and the second factor', () => {
  beforeAll(async () => {
    const admin = adminClient(); if (!admin) throw new Error('SUPABASE_SERVICE_ROLE_KEY is required')
    // Leftover factors from an earlier run would change what a password sign-in is allowed to do.
    for (const n of ['quentin', 'rosa']) {
      const a = await login(n)
      const list = await admin.auth.admin.mfa.listFactors({ userId: a.uid })
      for (const f of list.data?.factors ?? []) await admin.auth.admin.mfa.deleteFactor({ id: f.id, userId: a.uid })
    }
    const priya = await login('priya')   // dedicated user, so the shared fixtures are never disturbed
    org = must(await priya.client.rpc('create_organisation', { p_name: 'MFA Church', p_slug: `wc-mfa-${runId}`, p_timezone: 'UTC' }), 'create org') as string
    dept = (must(await priya.client.from('departments').insert({ organisation_id: org, name: 'Finance', space: 'finance' }).select('id').single(), 'dept') as { id: string }).id
    team = (must(await priya.client.from('teams').insert({ organisation_id: org, name: 'Finance Team', department_id: dept }).select('id').single(), 'team') as { id: string }).id
    const role = (must(await priya.client.from('roles').select('id,system_key'), 'roles') as { id: string; system_key: string }[])
    const invite = async (who: string, teams: string[]) => {
      const r = must(await priya.client.rpc('create_invitation', { p_org: org, p_email: `${who}@wc-test.example`, p_role: role.find((x) => x.system_key === 'member')!.id,
        p_scope_type: 'organisation', p_scope_id: null, p_team_ids: teams }), `invite ${who}`) as { token: string }[]
      must(await (await login(who)).client.rpc('accept_invitation', { p_token: r[0].token }), `accept ${who}`)
    }
    await invite('quentin', [team])    // a department member
    await invite('rosa', [])        // an ordinary member
  }, 60_000)

  it('every member of the new church has a five-digit oracle number, visible to the owner and to themselves only', async () => {
    const [priya, rosa] = [await login('priya'), await login('rosa')]
    const all = (await priya.client.from('member_numbers').select('oracle_number').eq('organisation_id', org)).data as { oracle_number: string }[]
    expect(all.length).toBe(3)
    for (const r of all) expect(r.oracle_number).toMatch(/^[1-9][0-9]{4}$/)
    expect(new Set(all.map((r) => r.oracle_number)).size).toBe(3)
    expect(rows(await rosa.client.from('member_numbers').select('oracle_number').eq('organisation_id', org))).toBe(1)
  })

  it('an ordinary member signs in with a password and is never asked for a second factor', async () => {
    const rosa = await login('rosa')
    const w = await mine(rosa)
    expect(w.mfa_required).toBe(false); expect(w.mfa_satisfied).toBe(true)
    expect(rows(await rosa.client.from('departments').select('id').eq('organisation_id', org))).toBe(1)
  })

  it('a department member with only a password sees the church as empty, and is told why', async () => {
    const quentin = await login('quentin')
    const w = await mine(quentin)
    expect(w.mfa_required).toBe(true); expect(w.mfa_satisfied).toBe(false)
    expect(rows(await quentin.client.from('departments').select('id').eq('organisation_id', org))).toBe(0)
    expect(rows(await quentin.client.from('teams').select('id').eq('organisation_id', org))).toBe(0)
    expect((await quentin.client.rpc('department_roster', { p_dept: dept })).error).not.toBeNull()
    expect(rows(await quentin.client.from('campuses').insert({ organisation_id: org, name: 'x' }).select())).toBe(0)
  })

  it('after enrolling and verifying an authenticator app the same person gets the church and their department tile', async () => {
    const quentin = await login('quentin')
    const enrol = await quentin.client.auth.mfa.enroll({ factorType: 'totp', friendlyName: `t-${runId}` })
    expect(enrol.error).toBeNull()
    const secret = enrol.data!.totp.secret
    const v = await quentin.client.auth.mfa.challengeAndVerify({ factorId: enrol.data!.id, code: totp(secret) })
    expect(v.error).toBeNull()
    const aal = await quentin.client.auth.mfa.getAuthenticatorAssuranceLevel()
    expect(aal.data?.currentLevel).toBe('aal2')

    const w = await mine(quentin)
    expect(w.mfa_required).toBe(true); expect(w.mfa_satisfied).toBe(true)
    const tiles = (await quentin.client.rpc('my_departments', { p_org: org })).data as { name: string; space: string }[]
    expect(tiles.map((t) => t.name)).toEqual(['Finance'])
    expect(tiles[0].space).toBe('finance')
    expect(rows(await quentin.client.rpc('department_roster', { p_dept: dept }))).toBe(1)
  })

  it('a fresh password sign-in is back at aal1 and gated again until the code is entered (enrolled user)', async () => {
    const { newClient, PASSWORD } = await import('../helpers/clients')
    const c = newClient()
    const s = await c.auth.signInWithPassword({ email: 'quentin@wc-test.example', password: PASSWORD })
    expect(s.error).toBeNull()
    const aal = await c.auth.mfa.getAuthenticatorAssuranceLevel()
    expect(aal.data).toMatchObject({ currentLevel: 'aal1', nextLevel: 'aal2' })    // this is what makes the app send them to /mfa
    expect(rows(await c.from('departments').select('id').eq('organisation_id', org))).toBe(0)
    const f = (await c.auth.mfa.listFactors()).data!.totp[0]
    // The secret is only shown at enrolment, so this assertion stops at "a code is required"; a wrong code must not upgrade the session.
    const bad = await c.auth.mfa.challengeAndVerify({ factorId: f.id, code: '000000' })
    expect(bad.error).not.toBeNull()
    expect(rows(await c.from('departments').select('id').eq('organisation_id', org))).toBe(0)
  })
})
