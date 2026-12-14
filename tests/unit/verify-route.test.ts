import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// Regression tests for src/app/api/tracks/verify/route.ts: the route must FAIL CLOSED. A track only reaches `ready` (finish_track) when every
// earlier step succeeded. A missing function, a permission error or any unexpected failure must never fall through to finish_track.

const m = vi.hoisted(() => ({
  userRpc: vi.fn(), adminRpc: vi.fn(), signed: vi.fn(),
  track: { id: '11111111-1111-4111-8111-111111111111', storage_path: 'o/t.wav', size_bytes: 0, mime_type: 'audio/wav', status: 'uploading' } as Record<string, unknown>,
}))
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: { id: 'u1' } } }) },
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: m.track }) }) }) }),
    rpc: m.userRpc,
  }),
}))
vi.mock('@supabase/supabase-js', () => ({ createClient: () => ({ storage: { from: () => ({ createSignedUrl: m.signed }) }, rpc: m.adminRpc }) }))

import { POST } from '@/app/api/tracks/verify/route'

function stereoWav(dataLen = 4000) {
  const b = new Uint8Array(44 + dataLen), v = new DataView(b.buffer), tag = (s: string, at: number) => b.set([...s].map((c) => c.charCodeAt(0)), at)
  tag('RIFF', 0); v.setUint32(4, 36 + dataLen, true); tag('WAVE', 8); tag('fmt ', 12); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 2, true)
  v.setUint32(24, 44100, true); v.setUint32(28, 44100 * 4, true); v.setUint16(32, 4, true); v.setUint16(34, 16, true); tag('data', 36); v.setUint32(40, dataLen, true)
  return b
}
const req = () => new Request('http://x/api/tracks/verify', { method: 'POST', body: JSON.stringify({ track: m.track.id }) })
const finishCalls = () => m.userRpc.mock.calls.filter((c) => c[0] === 'finish_track').length
const archiveCalls = () => m.userRpc.mock.calls.filter((c) => c[0] === 'archive_track').length

beforeEach(() => {
  const wav = stereoWav(); m.track.size_bytes = wav.length
  m.userRpc.mockReset().mockResolvedValue({ error: null }); m.adminRpc.mockReset().mockResolvedValue({ error: null })
  m.signed.mockReset().mockResolvedValue({ data: { signedUrl: 'http://storage/signed' } })
  vi.stubGlobal('fetch', vi.fn(async () => new Response(wav, { status: 206, headers: { 'content-range': `bytes 0-${wav.length - 1}/${wav.length}` } })))
  vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'service-key-for-tests'); vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'http://supabase.test')
  vi.stubEnv('TRACK_UPLOADS_ENABLED', 'true')
})
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals() })

describe('upload switch: paused unless exactly "true"', () => {
  for (const v of [undefined, '', 'false', 'TRUE', 'True', '1', 'yes', ' true', 'true ']) {
    it(`answers 503 and touches nothing when TRACK_UPLOADS_ENABLED is ${JSON.stringify(v)}`, async () => {
      if (v === undefined) vi.stubEnv('TRACK_UPLOADS_ENABLED', undefined as unknown as string); else vi.stubEnv('TRACK_UPLOADS_ENABLED', v)
      const r = await POST(req()); expect(r.status).toBe(503); expect((await r.json()).code).toBe('uploads_paused')
      expect(m.userRpc).not.toHaveBeenCalled(); expect(m.adminRpc).not.toHaveBeenCalled(); expect(m.signed).not.toHaveBeenCalled()
    })
  }
})

describe('happy path (control): everything succeeds', () => {
  it('records the check with the service role and then finishes, in that order', async () => {
    const r = await POST(req()); expect(r.status).toBe(200); expect((await r.json()).ok).toBe(true)
    expect(m.adminRpc).toHaveBeenCalledWith('mark_track_verified', { p_track: m.track.id, p_format: 'wav' }); expect(finishCalls()).toBe(1)
    expect(m.adminRpc.mock.invocationCallOrder[0]).toBeLessThan(m.userRpc.mock.invocationCallOrder.find((_, i) => m.userRpc.mock.calls[i][0] === 'finish_track')!)
  })
})

describe('fail closed: finish_track is never called when the verification record cannot be written', () => {
  const failures: [string, { code?: string; message: string }][] = [
    ['function does not exist (PostgREST PGRST202) — the old fail-open case', { code: 'PGRST202', message: 'Could not find the function public.mark_track_verified' }],
    ['function does not exist (Postgres 42883)', { code: '42883', message: 'function public.mark_track_verified(uuid, text) does not exist' }],
    ['permission denied (42501)', { code: '42501', message: 'permission denied for function mark_track_verified' }],
    ['not_uploading (23514)', { code: '23514', message: 'not_uploading' }],
    ['unexpected database failure (XX000)', { code: 'XX000', message: 'internal error' }],
    ['connection failure with no code', { message: 'fetch failed' }],
    ['timeout (57014)', { code: '57014', message: 'canceling statement due to statement timeout' }],
  ]
  for (const [name, error] of failures) {
    it(`503, track untouched, finish_track not called: ${name}`, async () => {
      m.adminRpc.mockResolvedValue({ error })
      const r = await POST(req()); expect(r.status).toBe(503); const j = await r.json(); expect(j.ok).toBe(false); expect(j.code).toBe('verification_unavailable')
      expect(finishCalls()).toBe(0); expect(archiveCalls()).toBe(0)
    })
  }
  it('503 and no finish_track when the admin call throws', async () => {
    m.adminRpc.mockRejectedValue(new Error('socket hang up')); const r = await POST(req()); expect(r.status).toBe(503); expect(finishCalls()).toBe(0)
  })
  it('503 and no finish_track when reading the stored file throws', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('network down') })); const r = await POST(req()); expect(r.status).toBe(503); expect(finishCalls()).toBe(0); expect(m.adminRpc).not.toHaveBeenCalled()
  })
  it('503 and no finish_track when the service key is not configured', async () => {
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', ''); const r = await POST(req()); expect(r.status).toBe(503); expect(finishCalls()).toBe(0); expect(m.adminRpc).not.toHaveBeenCalled()
  })
})

describe('fail closed: bad content never reaches the marker or finish_track', () => {
  it('a mono WAV is rejected and archived, with no verification record and no finish', async () => {
    const mono = stereoWav(); new DataView(mono.buffer).setUint16(22, 1, true); m.track.size_bytes = mono.length
    vi.stubGlobal('fetch', vi.fn(async () => new Response(mono, { status: 206, headers: { 'content-range': `bytes 0-${mono.length - 1}/${mono.length}` } })))
    const r = await POST(req()); expect(r.status).toBe(422); expect(archiveCalls()).toBe(1); expect(m.adminRpc).not.toHaveBeenCalled(); expect(finishCalls()).toBe(0)
  })
  it('a size that differs from the registered size is rejected', async () => {
    m.track.size_bytes = 999999; const r = await POST(req()); expect(r.status).toBe(422); expect(m.adminRpc).not.toHaveBeenCalled(); expect(finishCalls()).toBe(0)
  })
  it('a declared type that does not match the detected format is rejected', async () => {
    m.track.mime_type = 'audio/mpeg'; const r = await POST(req()); expect(r.status).toBe(422); expect(m.adminRpc).not.toHaveBeenCalled(); expect(finishCalls()).toBe(0)
  })
  it('a missing stored file is rejected', async () => {
    m.signed.mockResolvedValue({ data: null }); const r = await POST(req()); expect(r.status).toBe(422); expect(m.adminRpc).not.toHaveBeenCalled(); expect(finishCalls()).toBe(0)
  })
  it('when the database refuses finish_track the answer is an error, not success', async () => {
    m.userRpc.mockImplementation(async (fn: string) => (fn === 'finish_track' ? { error: { code: '23514', message: 'upload_mismatch' } } : { error: null }))
    const r = await POST(req()); expect(r.status).toBe(422); expect((await r.json()).ok).toBe(false)
  })
})
