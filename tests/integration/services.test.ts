// SVC-API-*: services and setlists through the real API with real JWTs. The owner plans and publishes; an ordinary member
// only ever sees the latest published revision. SQL-level coverage (every rule, with deliberate-breakage checks) is in
// supabase/tests/database/006_services.test.sql.
import { describe, it, expect, inject } from 'vitest'
import { login, rows, denied } from '../helpers/clients'

const w = inject('world')
const when = new Date(Date.now() + 9 * 86400000)
let svc = '', songId = '', itemId = '', songItem = ''
const title = `Sunday ${w.runId}`
const must = <T>(r: { data: T; error: { message: string } | null }, what: string): T => { if (r.error) throw new Error(`${what}: ${r.error.message}`); return r.data }

describe('SVC-API: planning (owner) and viewing (member)', () => {
  it("the owner plans a draft with a prayer and a song; the song brings its arrangement's sections and key", async () => {
    const alice = await login('alice')
    const song = must(await alice.client.from('songs').insert({ organisation_id: w.orgA, title: `Grace ${w.runId}`, default_key: 'G', default_bpm: 72, default_time_signature: '3/4' }).select('id').single(), 'song') as { id: string }
    songId = song.id
    const arr = must(await alice.client.from('song_arrangements').insert({ organisation_id: w.orgA, song_id: songId, name: 'Standard', key: 'A', bpm: 70, status: 'approved', is_default: true }).select('id').single(), 'arr') as { id: string }
    for (const [i, t] of ['intro', 'verse', 'chorus'].entries()) must(await alice.client.from('arrangement_sections').insert({ organisation_id: w.orgA, arrangement_id: arr.id, position: i + 1, section_type: t }), 'section')
    svc = (must(await alice.client.from('services').insert({ organisation_id: w.orgA, title, starts_at: when.toISOString(), ends_at: new Date(when.getTime() + 7200000).toISOString() }).select('id,status,timezone').single(), 'service') as { id: string; status: string; timezone: string }).id
    expect(must(await alice.client.rpc('add_programme_item', { p_service: svc, p_type: 'prayer', p_title: 'Opening prayer' }), 'item')).toBeTruthy()
    songItem = must(await alice.client.rpc('add_song_to_service', { p_service: svc, p_song: songId }), 'add song') as string
    const ss = must(await alice.client.from('service_songs').select('id,performance_key,bpm,time_signature').eq('programme_item_id', songItem).single(), 'ss') as { id: string; performance_key: string; bpm: number; time_signature: string }
    expect(ss).toMatchObject({ performance_key: 'A', bpm: 70, time_signature: '3/4' })
    expect(rows(await alice.client.from('service_song_sections').select('id').eq('service_song_id', ss.id))).toBe(3)
    itemId = ss.id
  })

  it('an ordinary member cannot create, and cannot see the draft or any of its parts', async () => {
    const dan = await login('dan')
    expect((await dan.client.from('services').insert({ organisation_id: w.orgA, title: 'Sneaky', starts_at: when.toISOString(), ends_at: new Date(when.getTime() + 3600000).toISOString() })).error).not.toBeNull()
    // The working-copy tables are empty for a member. Published revisions of OTHER services (made by suites running in parallel in this church)
    // are legitimately visible, so the revision check is limited to this test's own draft.
    for (const t of ['services', 'service_programme_items', 'service_songs', 'service_song_sections']) expect(rows(await dan.client.from(t).select('*').eq('organisation_id', w.orgA)), t).toBe(0)
    expect(rows(await dan.client.from('service_revisions').select('*').eq('service_id', svc))).toBe(0)
    expect(denied(await dan.client.rpc('publish_service', { p_service: svc }))).toBe(true)
    expect((await dan.client.rpc('add_programme_item', { p_service: svc, p_type: 'prayer', p_title: 'Hax' })).error).not.toBeNull()
  })

  it('status cannot be changed directly; publishing creates revision 1 that members can read', async () => {
    const [alice, dan] = [await login('alice'), await login('dan')]
    expect((await alice.client.from('services').update({ status: 'published' }).eq('id', svc).select()).error).not.toBeNull()
    expect(must(await alice.client.rpc('publish_service', { p_service: svc, p_summary: 'First' }), 'publish')).toBe(1)
    const r = (await dan.client.from('service_revisions').select('revision_number,kind,snapshot').eq('service_id', svc)).data as any[]
    expect(r.length).toBe(1)
    expect(r[0].snapshot.items.map((i: any) => i.title)).toEqual(['Opening prayer', `Grace ${w.runId}`])
    expect(r[0].snapshot.items[1].song.key).toBe('A')
    expect(rows(await dan.client.from('service_programme_items').select('id').eq('service_id', svc))).toBe(0)       // still no working copy for members
  })

  it('edits after publishing stay invisible to members until republished, then the change list says what moved', async () => {
    const [alice, dan] = [await login('alice'), await login('dan')]
    expect((await alice.client.from('service_songs').update({ performance_key: 'F' }).eq('id', itemId)).error).toBeNull()
    expect(((await alice.client.from('services').select('has_unpublished_changes').eq('id', svc).single()).data as any).has_unpublished_changes).toBe(true)
    expect(((await dan.client.from('service_revisions').select('snapshot').eq('service_id', svc)).data as any[])[0].snapshot.items[1].song.key).toBe('A')
    expect(must(await alice.client.rpc('publish_service', { p_service: svc, p_summary: 'Lower key' }), 'republish')).toBe(2)
    const latest = (await dan.client.from('service_revisions').select('revision_number,change_summary,is_material').eq('service_id', svc)).data as any[]
    expect(latest.length).toBe(1); expect(latest[0].revision_number).toBe(2); expect(latest[0].is_material).toBe(true)
    expect(latest[0].change_summary.join(' | ')).toContain('key A to F')
    expect(denied(await alice.client.rpc('publish_service', { p_service: svc }))).toBe(true)                        // nothing changed since
  })

  it('the library cannot rewrite a published plan, and a used song cannot be deleted', async () => {
    const alice = await login('alice')
    expect((await alice.client.from('songs').update({ title: 'Renamed' }).eq('id', songId)).error).toBeNull()
    const dan = await login('dan')
    expect(((await dan.client.from('service_revisions').select('snapshot').eq('service_id', svc)).data as any[])[0].snapshot.items[1].song.song_title).toBe(`Grace ${w.runId}`)
    expect((await alice.client.from('songs').delete().eq('id', songId)).error).not.toBeNull()
  })

  it('cancelling shows members the cancellation; a cancelled service is locked; another church sees nothing', async () => {
    const [alice, dan, judy] = [await login('alice'), await login('dan'), await login('judy')]
    expect((await alice.client.rpc('cancel_service', { p_service: svc, p_reason: 'Venue flooded' })).error).toBeNull()
    const r = ((await dan.client.from('service_revisions').select('kind,summary').eq('service_id', svc)).data as any[])[0]
    expect(r).toMatchObject({ kind: 'cancelled', summary: 'Venue flooded' })
    expect((await alice.client.rpc('add_programme_item', { p_service: svc, p_type: 'prayer', p_title: 'Late' })).error).not.toBeNull()
    for (const t of ['services', 'service_revisions', 'service_programme_items']) expect(rows(await judy.client.from(t).select('*').eq('organisation_id', w.orgA)), t).toBe(0)
    expect(denied(await judy.client.rpc('publish_service', { p_service: svc }))).toBe(true)
    expect(denied(await judy.client.rpc('duplicate_service', { p_service: svc, p_starts_at: when.toISOString() }))).toBe(true)
  })
})
