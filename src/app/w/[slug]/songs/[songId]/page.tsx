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
  const hasOrder = items.some((i) => i.sections.length > 0)
  const detailsDone = !!(s.default_key && s.default_time_signature)
  const rightsDone = r.rights_basis !== 'unknown'
  const wordsDone = lyricRows.length > 0
  const steps = [
    { id: 'step-1', done: detailsDone, title: 'About the song', hint: 'The key and beat pattern are needed' },
    { id: 'step-2', done: hasOrder, title: 'Order of the song', hint: 'Verse, Chorus, Bridge… in the order you sing them' },
    { id: 'step-3', done: rightsDone, title: 'Copyright', hint: 'Why our church may use this song' },
    { id: 'step-4', done: wordsDone, title: 'The words', hint: 'Type or paste the lyrics' },
  ]
  const panel = 'rounded-xl bg-white shadow'
  const sum = 'flex cursor-pointer items-center gap-3 p-4 font-semibold'
  const tick = (d: boolean) => <span aria-hidden className={`inline-flex h-6 w-6 items-center justify-center rounded-full text-sm ${d ? 'bg-emerald-600 text-white' : 'border-2 border-slate-300 text-slate-400'}`}>{d ? '✓' : ''}</span>
  const next = steps.find((x) => !x.done)
  return (
    <div className="space-y-4">
      <Link href={`/w/${slug}/songs`} className="text-sm text-indigo-700">&larr; All songs</Link>
      <div><h1 className="text-xl font-semibold">{s.title}{s.status !== 'active' && <span className="ml-2 rounded bg-amber-100 px-2 py-0.5 text-xs font-normal text-amber-800">{s.status === 'archived' ? 'put away' : 'unfinished'}</span>}</h1>
        {[s.original_artist, s.default_key && `Key ${s.default_key}`, s.default_bpm && `${s.default_bpm} beats/min`].filter(Boolean).length > 0 && <p className="text-sm text-slate-600">{[s.original_artist, s.default_key && `Key ${s.default_key}`, s.default_bpm && `${s.default_bpm} beats/min`].filter(Boolean).join(' · ')}</p>}</div>
      <nav aria-label="Steps for this song" className="rounded-xl border border-indigo-200 bg-indigo-50 p-3">
        <p className="mb-2 text-sm font-medium text-indigo-900">{next ? `Next: ${next.title.toLowerCase()}` : 'Everything is filled in. Well done!'}</p>
        <ol className="grid gap-2 sm:grid-cols-2">
          {steps.map((x, i) => (
            <li key={x.id}><a href={`#${x.id}`} className="flex items-center gap-2 rounded-lg bg-white px-3 py-2 text-sm shadow-sm hover:bg-indigo-100">{tick(x.done)}<span><strong>{i + 1}. {x.title}</strong><span className="block text-xs text-slate-500">{x.hint}</span></span></a></li>
          ))}
        </ol>
      </nav>
      <details id="step-1" className={panel} open={!detailsDone}>
        <summary className={sum}>{tick(detailsDone)} 1. About the song</summary>
        <div className="space-y-4 px-4 pb-4">
          <MetaEditor slug={slug} songId={songId} values={s} archived={s.status === 'archived'} />
          <div className="border-t border-slate-100 pt-3"><p className="mb-1 text-sm font-medium">Labels (optional)</p><TagEditor slug={slug} songId={songId} tags={mine} suggestions={[...tagName.values()]} /></div>
        </div>
      </details>
      <details id="step-2" className={panel} open={!hasOrder || detailsDone}>
        <summary className={sum}>{tick(hasOrder)} 2. Order of the song</summary>
        <div className="px-4 pb-4"><Arrangements slug={slug} songId={songId} items={items} songKey={s.default_key} songBpm={s.default_bpm} lyrics={{ texts: lyricTexts, show: lyricsOn || mine_.can_manage_rights, canEdit: mine_.can_manage_music && lyricsOn }} /></div>
      </details>
      <details id="step-3" className={panel} open={!rightsDone && hasOrder}>
        <summary className={sum}>{tick(rightsDone)} 3. Copyright</summary>
        <div className="space-y-4 px-4 pb-4">
          <RightsEditor slug={slug} songId={songId} values={r} />
          {mine_.can_manage_rights && <StoragePanel slug={slug} songId={songId} basis={r.rights_basis} licenceReference={r.licence_reference} accepted={mine_.accepted} lyricsOn={lyricsOn} storedCount={lyricRows.length} />}
        </div>
      </details>
      <details id="step-4" className={panel} open={rightsDone && hasOrder && !wordsDone}>
        <summary className={sum}>{tick(wordsDone)} 4. The words</summary>
        <div className="space-y-2 px-4 pb-4 text-sm text-slate-700">
          {lyricsOn
            ? <p>Open <strong>2. Order of the song</strong>. Under each part (Verse, Chorus…) press <strong>Add lyrics</strong>, or use <strong>Paste all the lyrics at once</strong> to fill every part in one go.</p>
            : <p>The words can be added after step 3 is filled in{mine_.can_manage_rights ? ' and you press “Show the words of this song” there' : ', and a church leader who looks after copyright switches the words on'}.</p>}
          {lyricsOn && !mine_.can_manage_music && lyricRows.length > 0 && <p className="text-xs text-slate-500">The words are shown with each part in step 2, with the copyright notice.</p>}
        </div>
      </details>
    </div>
  )
}
