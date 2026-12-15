import Link from 'next/link'
import { PageHero } from '@/components/page-hero'
import { MusicArt } from '@/components/art'
import { getWorkspace } from '@/lib/workspace'
import { NewSongForm } from './new-song-form'
import { MusicTabs } from '@/components/music-tabs'

type Song = { id: string; title: string; subtitle: string | null; original_artist: string | null; default_key: string | null; default_bpm: number | null; default_time_signature: string | null; status: string }

export default async function SongsPage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ q?: string; tag?: string; status?: string }> }) {
  const { slug } = await params
  const { q = '', tag = '', status = '' } = await searchParams
  const { supabase, ws } = await getWorkspace(slug)
  const org = ws.organisation_id
  const safeQ = q.replace(/[,()%*\\_]/g, ' ').trim()          // keep user text out of the filter grammar
  let query = supabase.from('songs').select('id,title,subtitle,original_artist,default_key,default_bpm,default_time_signature,status').eq('organisation_id', org).order('title').limit(300)
  query = status === 'archived' || status === 'draft' || status === 'active' ? query.eq('status', status) : query.neq('status', 'archived')
  if (safeQ) query = query.or(`title.ilike.%${safeQ}%,original_artist.ilike.%${safeQ}%,subtitle.ilike.%${safeQ}%`)
  if (tag) {
    const ids = ((await supabase.from('song_tags').select('song_id').eq('tag_id', tag)).data ?? []) as { song_id: string }[]
    query = query.in('id', ids.length ? ids.map((r) => r.song_id) : ['00000000-0000-0000-0000-000000000000'])
  }
  const [songs, tags, songTags, rights] = await Promise.all([
    query,
    supabase.from('tags').select('id,name').eq('organisation_id', org).order('name'),
    supabase.from('song_tags').select('song_id,tag_id').eq('organisation_id', org),
    supabase.from('song_rights').select('song_id,rights_basis').eq('organisation_id', org),
  ])
  const tagName = new Map(((tags.data ?? []) as { id: string; name: string }[]).map((t) => [t.id, t.name]))
  const tagsOf = new Map<string, string[]>()
  for (const r of (songTags.data ?? []) as { song_id: string; tag_id: string }[]) tagsOf.set(r.song_id, [...(tagsOf.get(r.song_id) ?? []), tagName.get(r.tag_id) ?? ''])
  const unknownRights = new Set(((rights.data ?? []) as { song_id: string; rights_basis: string }[]).filter((r) => r.rights_basis === 'unknown').map((r) => r.song_id))
  const list = (songs.data ?? []) as Song[]
  const arrs = list.length ? ((await supabase.from('song_arrangements').select('id,song_id').in('song_id', list.map((x) => x.id))).data ?? []) as { id: string; song_id: string }[] : []
  const secs = arrs.length ? ((await supabase.from('arrangement_sections').select('id,arrangement_id').in('arrangement_id', arrs.map((a) => a.id))).data ?? []) as { id: string; arrangement_id: string }[] : []
  const lyr = secs.length ? ((await supabase.from('arrangement_section_lyrics').select('section_id').in('section_id', secs.map((x) => x.id))).data ?? []) as { section_id: string }[] : []
  const secArr = new Map(secs.map((x) => [x.id, x.arrangement_id])), arrSong = new Map(arrs.map((a) => [a.id, a.song_id]))
  const withWords = new Set(lyr.map((l) => arrSong.get(secArr.get(l.section_id) ?? '') ?? ''))
  const sel = 'mt-1 block rounded border border-slate-300 px-3 py-1.5 text-sm'
  return (
    <section className="space-y-4">
      <PageHero tone="violet" icon="note" title="Our songs" art={<MusicArt className="w-full drop-shadow-2xl" />} text="Every song with its key, words and parts, ready for rehearsal and Sunday." />
      <NewSongForm slug={slug} />
      <form className="flex flex-wrap items-end gap-2" role="search">
        <label className="text-sm">Find a song<input name="q" defaultValue={q} placeholder="Type a title or artist" className={sel} /></label>
        <label className="text-sm">Label
          <select name="tag" defaultValue={tag} className={sel}><option value="">All labels</option>
            {[...tagName].map(([id, n]) => <option key={id} value={id}>{n}</option>)}</select></label>
        <label className="text-sm">Show
          <select name="status" defaultValue={status} className={sel}><option value="">Songs in use and unfinished</option><option value="active">Songs in use</option><option value="draft">Unfinished songs</option><option value="archived">Put away</option></select></label>
        <button className="rounded bg-indigo-600 px-3 py-1.5 text-sm font-medium text-white">Show</button>
        {(q || tag || status) && <Link href={`/w/${slug}/songs`} className="text-sm text-indigo-700">Show all</Link>}
      </form>
      <p className="text-sm text-slate-500">{list.length} {list.length === 1 ? 'song' : 'songs'}</p>
      <ul className="space-y-2">
        {list.map((s) => (
          <li key={s.id}>
            <Link href={`/w/${slug}/songs/${s.id}`} className="block rounded-xl bg-white p-4 shadow hover:bg-slate-50">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span><span className="font-medium text-indigo-700">{s.title}</span>{s.subtitle && <span className="ml-2 text-sm text-slate-500">{s.subtitle}</span>}</span>
                <span className="text-xs text-slate-500">{[s.default_key, s.default_time_signature, s.default_bpm && `${s.default_bpm} beats/min`].filter(Boolean).join(' · ')}</span>
              </div>
              <div className="mt-1 flex flex-wrap items-center gap-2 text-xs">
                {s.original_artist && <span className="text-slate-600">{s.original_artist}</span>}
                {s.status !== 'active' && <span className="rounded bg-amber-100 px-2 py-0.5 text-amber-800">{s.status === 'draft' ? 'unfinished' : 'put away'}</span>}
                {!s.default_key && <span className="rounded bg-red-100 px-2 py-0.5 text-red-800">key missing</span>}
                {!s.default_time_signature && <span className="rounded bg-red-100 px-2 py-0.5 text-red-800">beat pattern missing</span>}
                {!withWords.has(s.id) && <span className="rounded bg-red-100 px-2 py-0.5 text-red-800">words missing</span>}
                {unknownRights.has(s.id) && <span className="rounded bg-slate-100 px-2 py-0.5 text-slate-600">copyright not filled in</span>}
                {(tagsOf.get(s.id) ?? []).map((t) => <span key={t} className="rounded-full bg-indigo-50 px-2 py-0.5 text-indigo-800">{t}</span>)}
              </div>
            </Link>
          </li>
        ))}
        {!list.length && <li className="text-slate-600">No songs here yet. Type a song title in the box above and press “Add this song”.</li>}
      </ul>
    </section>
  )
}
