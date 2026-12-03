// LYR-API-*: the copyright acceptance step and lyrics through the real API with real JWTs. SQL-level coverage (every rule, with deliberate-breakage
// checks) is in supabase/tests/database/009_rights_and_lyrics.test.sql.
import { describe, it, expect, inject } from 'vitest'
import { login, rows, denied } from '../helpers/clients'

const w = inject('world')
const must = <T>(r: { data: T; error: { message: string } | null }, what: string): T => { if (r.error) throw new Error(`${what}: ${r.error.message}`); return r.data }
let songId = '', verse = '', chorus = '', svc = ''

describe('LYR-API: the gate', () => {
  it('lyrics cannot be switched on until the policy is accepted and the rights are recorded', async () => {
    const [alice, dan] = [await login('alice'), await login('dan')]
    songId = (must(await alice.client.from('songs').insert({ organisation_id: w.orgA, title: `Hymn ${w.runId}` }).select('id').single(), 'song') as { id: string }).id
    const arr = must(await alice.client.from('song_arrangements').insert({ organisation_id: w.orgA, song_id: songId, name: 'Standard', status: 'approved', is_default: true }).select('id').single(), 'arr') as { id: string }
    verse = (must(await alice.client.from('arrangement_sections').insert({ organisation_id: w.orgA, arrangement_id: arr.id, position: 1, section_type: 'verse', label: 'Verse 1' }).select('id').single(), 'verse') as { id: string }).id
    chorus = (must(await alice.client.from('arrangement_sections').insert({ organisation_id: w.orgA, arrangement_id: arr.id, position: 2, section_type: 'chorus', label: 'Chorus' }).select('id').single(), 'chorus') as { id: string }).id
    expect(denied(await dan.client.rpc('accept_music_rights_policy', { p_org: w.orgA }))).toBe(true)             // a plain member cannot accept for the church
    expect((await alice.client.rpc('save_section_lyrics', { p_section: verse, p_body: 'too early' })).error).not.toBeNull()
    expect((await alice.client.rpc('accept_music_rights_policy', { p_org: w.orgA })).error).toBeNull()
    expect((await alice.client.rpc('set_song_storage', { p_song: songId, p_lyrics: true })).error?.message).toContain('rights_basis_required')
    expect((await alice.client.from('song_rights').update({ rights_basis: 'licensed_ccli' }).eq('song_id', songId)).error).toBeNull()
    expect((await alice.client.rpc('set_song_storage', { p_song: songId, p_lyrics: true })).error?.message).toContain('licence_reference_required')
    expect((await alice.client.from('song_rights').update({ licence_reference: 'CCLI 1234567', copyright_holder: 'A. Writer', copyright_year: 1990 }).eq('song_id', songId)).error).toBeNull()
    expect((await alice.client.rpc('set_song_storage', { p_song: songId, p_lyrics: true })).error).toBeNull()
    expect((await alice.client.from('song_rights').update({ allow_lyrics_storage: false }).eq('song_id', songId)).error).not.toBeNull()   // the flag is never directly writable
  })
})

describe('LYR-API: writing and reading', () => {
  it('a manager writes lyrics; a member reads them but cannot write', async () => {
    const [alice, dan] = [await login('alice'), await login('dan')]
    expect((await alice.client.rpc('save_section_lyrics', { p_section: verse, p_body: 'Words of the verse' })).error).toBeNull()
    expect((await alice.client.rpc('save_section_lyrics', { p_section: chorus, p_body: 'Words of the chorus' })).error).toBeNull()
    expect(denied(await dan.client.rpc('save_section_lyrics', { p_section: verse, p_body: 'hax' }))).toBe(true)
    expect(rows(await dan.client.from('arrangement_section_lyrics').select('*').in('section_id', [verse, chorus]))).toBe(2)
    expect((await alice.client.rpc('save_section_lyrics', { p_section: verse, p_body: 'x'.repeat(4001) })).error).not.toBeNull()
  })
  it('lyrics reach a published service, with their attribution, from the published structure only', async () => {
    const [alice, dan] = [await login('alice'), await login('dan')]
    svc = (must(await alice.client.from('services').insert({ organisation_id: w.orgA, title: `Lyrics ${w.runId}`, starts_at: new Date(Date.now() + 10 * 86400000).toISOString(), ends_at: new Date(Date.now() + 10 * 86400000 + 7200000).toISOString() }).select('id').single(), 'svc') as { id: string }).id
    must(await alice.client.rpc('add_song_to_service', { p_service: svc, p_song: songId }), 'add')
    expect(denied(await dan.client.rpc('service_lyrics', { p_service: svc }))).toBe(true)                        // unpublished: members cannot read
    expect(((await alice.client.rpc('service_lyrics', { p_service: svc })).data as any[]).length).toBe(2)       // the planner reads the working copy
    expect(must(await alice.client.rpc('publish_service', { p_service: svc }), 'publish')).toBe(1)
    const r = (await dan.client.rpc('service_lyrics', { p_service: svc })).data as any[]
    expect(r.map((x) => x.label)).toEqual(['Verse 1', 'Chorus'])
    expect(r[0]).toMatchObject({ copyright_holder: 'A. Writer', copyright_year: 1990, licence_reference: 'CCLI 1234567' })
    const snap = ((await dan.client.from('service_revisions').select('snapshot').eq('service_id', svc)).data as any[])[0].snapshot
    expect(JSON.stringify(snap)).not.toContain('Words of the verse')                                             // the words are never copied into a snapshot
  })
})

describe('LYR-API: switching off and takedown', () => {
  it('switching storage off hides the lyrics everywhere at once; a rights manager can still see and purge them', async () => {
    const [alice, dan, judy] = [await login('alice'), await login('dan'), await login('judy')]
    expect((await alice.client.rpc('set_song_storage', { p_song: songId, p_lyrics: false })).error).toBeNull()
    expect(rows(await dan.client.from('arrangement_section_lyrics').select('*').in('section_id', [verse, chorus]))).toBe(0)
    expect(((await dan.client.rpc('service_lyrics', { p_service: svc })).data as any[]).length).toBe(0)
    expect(((await alice.client.rpc('service_lyrics', { p_service: svc })).data as any[]).length).toBe(0)       // the gate is the flag, not the role
    expect(rows(await alice.client.from('arrangement_section_lyrics').select('*').in('section_id', [verse, chorus]))).toBe(2)
    expect(denied(await dan.client.rpc('purge_song_lyrics', { p_song: songId }))).toBe(true)
    expect(denied(await judy.client.rpc('service_lyrics', { p_service: svc }))).toBe(true)
    expect(must(await alice.client.rpc('purge_song_lyrics', { p_song: songId }), 'purge')).toBe(2)
    expect(rows(await alice.client.from('arrangement_section_lyrics').select('*').in('section_id', [verse, chorus]))).toBe(0)
  })
  it('losing the rights basis switches storage off by itself', async () => {
    const alice = await login('alice')
    expect((await alice.client.rpc('set_song_storage', { p_song: songId, p_lyrics: true })).error).toBeNull()
    expect((await alice.client.from('song_rights').update({ rights_basis: 'unknown' }).eq('song_id', songId)).error).toBeNull()
    expect(((await alice.client.from('song_rights').select('allow_lyrics_storage').eq('song_id', songId).single()).data as any).allow_lyrics_storage).toBe(false)
  })
})
