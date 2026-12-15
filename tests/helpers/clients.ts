import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import WS from 'ws'

export const URL_ = process.env.SUPABASE_URL ?? 'http://127.0.0.1:54321'
export const ANON_KEY = process.env.SUPABASE_ANON_KEY ?? ''
export const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY ?? ''   // fixtures only; NEVER used for assertions about RLS
export const PASSWORD = 'Wc-Test-Password-1!'                              // public synthetic test value (see supabase/seed.sql)

// Node's `ws` does not read proxy variables; route through the proxy only if one is configured (e.g. sandboxed CI).
let wsTransport: any = WS
const proxy = process.env.HTTPS_PROXY ?? process.env.https_proxy
if (proxy && URL_.startsWith('https://')) {
  const { HttpsProxyAgent } = await import('https-proxy-agent')
  const agent = new HttpsProxyAgent(proxy)
  wsTransport = class extends WS { constructor(url: any, protocols: any) { super(url, protocols, { agent }) } }
}

export function newClient(): SupabaseClient {
  if (!ANON_KEY) throw new Error('SUPABASE_ANON_KEY is not set (see .env.example)')
  return createClient(URL_, ANON_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
    realtime: { transport: wsTransport },
  })
}
export const adminClient = (): SupabaseClient | null =>
  SERVICE_KEY ? createClient(URL_, SERVICE_KEY, { auth: { persistSession: false, autoRefreshToken: false } }) : null

export type Actor = { name: string; client: SupabaseClient; uid: string; token: string }
const cache = new Map<string, Promise<Actor>>()
/** Sign in a synthetic seed user with a REAL password session (a real JWT, exactly as a browser would hold). */
export function login(name: string): Promise<Actor> {
  if (!cache.has(name)) cache.set(name, (async () => {
    const client = newClient()
    const { data, error } = await client.auth.signInWithPassword({ email: `${name}@wc-test.example`, password: PASSWORD })
    if (error || !data.session) throw new Error(`login ${name}: ${error?.message}`)
    await client.realtime.setAuth(data.session.access_token)
    return { name, client, uid: data.user.id, token: data.session.access_token }
  })())
  return cache.get(name)!
}
export const anon = () => newClient()

export const rows = (r: { data: unknown }) => (Array.isArray(r.data) ? r.data.length : r.data ? 1 : 0)
/** A read is "denied" if it errors or returns zero rows; a write is denied if it errors or affects zero rows. */
export const denied = (r: { data: unknown; error: unknown }) => !!r.error || rows(r) === 0
export const errText = (r: { error: { message?: string } | null }) => r.error?.message ?? ''
export const sleep = (ms: number) => new Promise((res) => setTimeout(res, ms))

/** Fixtures only: create a church with `owner` as its Owner. Ordinary users can no longer create churches (M-060), so the
 *  suites go through the service-role operator function, exactly as an operator would. */
export async function createChurch(owner: string, name: string, slug: string, tz: string, country: string | null = null) {
  const admin = adminClient(); if (!admin) throw new Error('SUPABASE_SERVICE_ROLE_KEY is required')
  const o = await login(owner)
  return admin.rpc('create_organisation_for', { p_owner: o.uid, p_name: name, p_slug: slug, p_timezone: tz, p_country_code: country })
}

/** Rehearsal planning belongs to the Choir Leader / Band Director roles only (M-070). The shared world has no such person, so the three rehearsal
 *  suites give carol (team leader of the band) the Band Director role for the length of the file and take it away again afterwards. Files run one
 *  at a time (vitest.config.ts), so nothing else sees the extra role. */
export function bandDirectorFor(w: { orgA: string; mem: Record<string, { A?: string }>; ids: { team1: string } }, who = 'carol') {
  let id: string | null = null
  return {
    async grant() {
      const admin = adminClient(); if (!admin) throw new Error('service role key required')
      const role = (await admin.from('roles').select('id').eq('system_key', 'band_director').single()).data as { id: string }
      const r = await admin.from('membership_role_assignments').insert({ organisation_id: w.orgA, membership_id: w.mem[who].A, role_id: role.id, scope_type: 'team', team_id: w.ids.team1 }).select('id').single()
      if (r.error) throw new Error('grant band director: ' + r.error.message)
      id = (r.data as { id: string }).id
    },
    async revoke() {
      const admin = adminClient(); if (id && admin) await admin.from('membership_role_assignments').update({ revoked_at: new Date().toISOString() }).eq('id', id)
    },
  }
}
