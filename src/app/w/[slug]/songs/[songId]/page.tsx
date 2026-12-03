import Link from 'next/link'
import { notFound } from 'next/navigation'
import { getWorkspace } from '@/lib/workspace'
import { MetaEditor, RightsEditor, TagEditor, type RightsValues } from './editors'
import { Arrangements, type Arrangement, type Section } from './arrangements'
import { StoragePanel } from './storage-panel'
import type { MyRights } from '@/lib/rights'
import type { SongValues } from '../song-fields'

type SongRec = SongValues & { id: string; status: string; archived_at: string | null }
type ArrRec = Omit<Arrangement, 'sections'>

export default async function SongPage({ params }: { params: Promise<{ slug: string; songId: string }> }) {
  const { slug, songId } = await params
  const { supabase, ws } = await getWorkspace(slug)
  const org = ws.organisation_id
  const { data: song } = await supabase.from('songs').select('id,title,subtitle,original_artist,default_key,default_bpm,default_time_signature,language,ccli_song_number,description,status,archived_at').eq('organisation_id', org).eq('id', songId).maybeSingle()
  if (!song) notFound()
  const [rights, songTags, allTags, arrs, myRightsRes] = await Promise.all([
    supabase.from('song_rights').select('rights_basis,copyright_holder,copyright_year,publisher,licence_reference,attribution_text,restrictions,allow_lyrics_storage').eq('song_id', songId).maybeSingle(),
    supabase.from('song_tags').select('tag_id').eq('song_id', songId),
    supabase.from('tags').select('id,name').eq('organisation_id', org).order('name'),
    supabase.from('song_arrangements').select('id,name,key,bpm,time_signature,status,is_default,version').eq('song_id', songId).order('created_at'),
    supabase.rpc('my_music_rights', { p_org: org }),
  ])
  const mine_ = ((myRightsRes.data ?? []) as MyRights[])[0] ?? { policy_version: 'v1', accepted: false, can_manage_rights: false, can_manage_music: false }
  const arrList = (arrs.data ?? []) as ArrRec[]
  const secs = arrList.length ? ((await supabase.from('arrangement_sections').select('id,arrangement_id,position,section_type,label,repeat_count').in('arrangement_id', arrList.map((a) => a.id)).order('position')).data ?? []) as (Section & { arrangement_id: string })[] : []
  const lyricRows = secs.length ? ((await supabase.from('arrangement_section_lyrics').select('section_id,body').in('section_id', secs.map((x) => x.id))).data ?? []) as { section_id: string; body: string }[] : []
  const lyricTexts = Object.fromEntries(lyricRows.map((l) => [l.section_id, l.body]))
  const items: Arrangement[] = arrList.map((a) => ({ ...a, sections: secs.filter((s) => s.arrangement_id === a.id) }))
  const tagName = new Map(((allTags.data ?? []) as { id: string; name: string }[]).map((t) => [t.id, t.name]))
  const mine = ((songTags.data ?? []) as { tag_id: string }[]).map((r) => ({ id: r.tag_id, name: tagName.get(r.tag_id) ?? '' })).filter((t) => t.name)
  const s = song as SongRec
  const r = (rights.data ?? { rights_basis: 'unknown', copyright_holder: null, copyright_year: null, publisher: null, licence_reference: null, attribution_text: null, restrictions: null }) as RightsValues & { allow_lyrics_storage?: boolean }
  const lyricsOn = !!(rights.data as { allow_lyrics_storage?: boolean } | null)?.allow_lyrics_storage
  return (
    <div className="space-y-4">
      <Link href={`/w/${slug}/songs`} className="text-sm text-indigo-700">&larr; All songs</Link>
      <div><h1 className="text-xl font-semibold">{s.title}{s.status !== 'active' && <span className="ml-2 rounded bg-amber-100 px-2 py-0.5 text-xs font-normal text-amber-800">{s.status}</span>}</h1>
        {r.rights_basis === 'unknown' && <p className="mt-1 text-sm text-amber-700">Rights have not been recorded for this song yet.</p>}</div>
      <MetaEditor slug={slug} songId={songId} values={s} archived={s.status === 'archived'} />
      <TagEditor slug={slug} songId={songId} tags={mine} suggestions={[...tagName.values()]} />
      <Arrangements slug={slug} songId={songId} items={items} lyrics={{ texts: lyricTexts, show: lyricsOn || mine_.can_manage_rights, canEdit: mine_.can_manage_music && lyricsOn }} />
      <RightsEditor slug={slug} songId={songId} values={r} />
      {mine_.can_manage_rights && <StoragePanel slug={slug} songId={songId} basis={r.rights_basis} licenceReference={r.licence_reference} accepted={mine_.accepted} lyricsOn={lyricsOn} storedCount={lyricRows.length} />}
      {lyricsOn && !mine_.can_manage_music && lyricRows.length > 0 && <p className="text-xs text-slate-500">Lyrics are shown with each section above, with the copyright notice below.</p>}
    </div>
  )
}
