// MUS-*: music library security (RLS_SECURITY_SPECIFICATION.md 6.7): tenant isolation, permissions, drafts, rights safeguards.
import { describe, it, expect, inject } from 'vitest'
import { login, rows, denied } from '../helpers/clients'

const w = inject('world')
let songA = '', arrApproved = '', arrDraft = ''

describe('MUS: creation, stamping and the default-restrictive rights record', () => {
  it('an admin (music.manage) creates a song; authorship is server-stamped and a rights row appears', async () => {
    const bob = await login('bob')
    const ins = await bob.client.from('songs').insert({ organisation_id: w.orgA, title: 'Amazing Grace', original_artist: 'John Newton', default_key: 'G' }).select('id,created_by_membership_id,updated_by_membership_id').single()
    expect(ins.error).toBeNull()
    songA = ins.data!.id
    expect(ins.data!.created_by_membership_id).toBe(w.mem.bob.A)
    const rights = await bob.client.from('song_rights').select('rights_basis,allow_lyrics_storage,allow_chart_storage,allow_audio_storage').eq('song_id', songA).single()
    expect(rights.data).toEqual({ rights_basis: 'unknown', allow_lyrics_storage: false, allow_chart_storage: false, allow_audio_storage: false })
  })
  it('authorship and tenant cannot be forged or changed by the client', async () => {
    const bob = await login('bob')
    expect((await bob.client.from('songs').insert({ organisation_id: w.orgA, title: 'Forged', created_by_membership_id: w.mem.alice.A }).select()).error).not.toBeNull()
    expect((await bob.client.from('songs').update({ organisation_id: w.orgB }).eq('id', songA).select()).error).not.toBeNull()
    expect((await bob.client.from('songs').update({ created_by_membership_id: w.mem.alice.A }).eq('id', songA).select()).error).not.toBeNull()
  })
  it('input validation: bad key / bpm / blank title rejected', async () => {
    const bob = await login('bob')
    for (const bad of [{ title: 'x', default_key: 'H' }, { title: 'x', default_bpm: 5 }, { title: '   ' }, { title: 'x', default_time_signature: '4/5' }])
      expect((await bob.client.from('songs').insert({ organisation_id: w.orgA, ...bad })).error).not.toBeNull()
  })
})

describe('MUS: permissions inside a church', () => {
  it('a plain member can read the library (positive twin) but not change it', async () => {
    const dan = await login('dan')
    expect(rows(await dan.client.from('songs').select('id').eq('id', songA))).toBe(1)
    expect((await dan.client.from('songs').insert({ organisation_id: w.orgA, title: 'Nope' }).select()).error).not.toBeNull()
    expect(denied(await dan.client.from('songs').update({ title: 'hax' }).eq('id', songA).select())).toBe(true)
    expect(denied(await dan.client.from('songs').delete().eq('id', songA).select())).toBe(true)
    expect((await dan.client.from('tags').insert({ organisation_id: w.orgA, name: 'x' }).select()).error).not.toBeNull()
  })
  it('rights are editable only with music.rights.manage, and the storage gates are not client-writable', async () => {
    const bob = await login('bob'), dan = await login('dan')
    expect(rows(await bob.client.from('song_rights').update({ rights_basis: 'public_domain', copyright_holder: 'n/a' }).eq('song_id', songA).select())).toBe(1)
    expect(denied(await dan.client.from('song_rights').update({ rights_basis: 'original_work' }).eq('song_id', songA).select())).toBe(true)
    expect((await bob.client.from('song_rights').update({ allow_lyrics_storage: true }).eq('song_id', songA).select()).error).not.toBeNull()
    expect((await bob.client.from('song_rights').insert({ organisation_id: w.orgA, song_id: songA }).select()).error).not.toBeNull()
    const r = await bob.client.from('song_rights').select('reviewed_by_membership_id').eq('song_id', songA).single()
    expect(r.data!.reviewed_by_membership_id).toBe(w.mem.bob.A)               // reviewer stamped server-side
  })
  it('tags and song tags are managed by music.manage only', async () => {
    const bob = await login('bob'), dan = await login('dan')
    const tag = await bob.client.from('tags').insert({ organisation_id: w.orgA, name: 'Hymn' }).select('id').single()
    expect(tag.error).toBeNull()
    expect((await bob.client.from('song_tags').insert({ organisation_id: w.orgA, song_id: songA, tag_id: tag.data!.id })).error).toBeNull()
    expect((await dan.client.from('song_tags').insert({ organisation_id: w.orgA, song_id: songA, tag_id: tag.data!.id })).error).not.toBeNull()
    expect(rows(await dan.client.from('song_tags').select('tag_id').eq('song_id', songA))).toBe(1)
  })
})

describe('MUS: arrangements, drafts and section ordering', () => {
  it('a draft arrangement is invisible to a plain member; an approved one is visible', async () => {
    const bob = await login('bob'), dan = await login('dan')
    const d = await bob.client.from('song_arrangements').insert({ organisation_id: w.orgA, song_id: songA, name: 'Draft take', status: 'draft' }).select('id').single()
    const a = await bob.client.from('song_arrangements').insert({ organisation_id: w.orgA, song_id: songA, name: 'Sunday', status: 'approved', is_default: true, key: 'G' }).select('id').single()
    expect(d.error).toBeNull(); expect(a.error).toBeNull()
    arrDraft = d.data!.id; arrApproved = a.data!.id
    expect(rows(await dan.client.from('song_arrangements').select('id').eq('id', arrDraft))).toBe(0)
    expect(rows(await dan.client.from('song_arrangements').select('id').eq('id', arrApproved))).toBe(1)
    expect((await dan.client.from('song_arrangements').insert({ organisation_id: w.orgA, song_id: songA, name: 'x' }).select()).error).not.toBeNull()
  })
  it('only one default arrangement per song', async () => {
    const bob = await login('bob')
    expect((await bob.client.from('song_arrangements').insert({ organisation_id: w.orgA, song_id: songA, name: 'Second default', status: 'approved', is_default: true })).error).not.toBeNull()
  })
  it('sections can be added, reordered by the RPC, and bump the arrangement version; members cannot reorder', async () => {
    const bob = await login('bob'), dan = await login('dan')
    const v0 = (await bob.client.from('song_arrangements').select('version').eq('id', arrApproved).single()).data!.version
    for (const [i, t] of ['verse', 'chorus', 'bridge'].entries())
      expect((await bob.client.from('arrangement_sections').insert({ organisation_id: w.orgA, arrangement_id: arrApproved, position: i + 1, section_type: t })).error).toBeNull()
    expect((await bob.client.from('arrangement_sections').insert({ organisation_id: w.orgA, arrangement_id: arrApproved, position: 2, section_type: 'tag' })).error).not.toBeNull()   // duplicate position
    const list = async () => ((await bob.client.from('arrangement_sections').select('id,section_type,position').eq('arrangement_id', arrApproved).order('position')).data ?? []) as { id: string; section_type: string; position: number }[]
    let s = await list(); expect(s.map((x) => x.section_type)).toEqual(['verse', 'chorus', 'bridge'])
    expect((await bob.client.rpc('move_arrangement_section', { p_section: s[2].id, p_delta: -1 })).error).toBeNull()
    s = await list(); expect(s.map((x) => x.section_type)).toEqual(['verse', 'bridge', 'chorus'])
    expect((await dan.client.rpc('move_arrangement_section', { p_section: s[0].id, p_delta: 1 })).error).not.toBeNull()
    expect((await dan.client.from('arrangement_sections').insert({ organisation_id: w.orgA, arrangement_id: arrApproved, position: 9, section_type: 'outro' })).error).not.toBeNull()
    // a gap left by a removed section must not block reordering
    s = await list()
    expect((await bob.client.from('arrangement_sections').delete().eq('id', s[1].id)).error).toBeNull()        // leaves positions 1 and 3
    s = await list(); expect(s.map((x) => x.position)).toEqual([1, 3])
    expect((await bob.client.rpc('move_arrangement_section', { p_section: s[1].id, p_delta: -1 })).error).toBeNull()
    s = await list(); expect(s.map((x) => x.section_type)).toEqual(['chorus', 'verse'])
    const v1 = (await bob.client.from('song_arrangements').select('version').eq('id', arrApproved).single()).data!.version
    expect(v1).toBeGreaterThan(v0)
  })
})

describe('MUS: tenant isolation (MUL)', () => {
  it("another church's owner sees none of church A's music and cannot write into it", async () => {
    const judy = await login('judy')
    expect(rows(await judy.client.from('songs').select('id').eq('organisation_id', w.orgA))).toBe(0)
    expect(rows(await judy.client.from('song_rights').select('song_id').eq('song_id', songA))).toBe(0)
    expect(rows(await judy.client.from('song_arrangements').select('id').eq('song_id', songA))).toBe(0)
    expect(rows(await judy.client.from('arrangement_sections').select('id').eq('arrangement_id', arrApproved))).toBe(0)
    expect((await judy.client.from('songs').insert({ organisation_id: w.orgA, title: 'Cross-tenant' }).select()).error).not.toBeNull()
    expect(denied(await judy.client.from('songs').update({ title: 'hax' }).eq('id', songA).select())).toBe(true)
    expect(denied(await judy.client.from('songs').delete().eq('id', songA).select())).toBe(true)
    expect((await judy.client.rpc('move_arrangement_section', { p_section: arrApproved, p_delta: 1 })).error).not.toBeNull()
  })
  it('a song cannot be linked to another church\'s tag (composite tenant FK)', async () => {
    const bob = await login('bob'), judy = await login('judy')
    const tagB = await judy.client.from('tags').insert({ organisation_id: w.orgB, name: 'B-only' }).select('id').single()
    expect(tagB.error).toBeNull()
    expect((await bob.client.from('song_tags').insert({ organisation_id: w.orgA, song_id: songA, tag_id: tagB.data!.id })).error).not.toBeNull()
  })
  it('an admin of church A cannot create music in church B', async () => {
    const bob = await login('bob')
    expect((await bob.client.from('songs').insert({ organisation_id: w.orgB, title: 'Sneaky' }).select()).error).not.toBeNull()
  })
})
