'use client'
import { useKeepInput } from '@/lib/use-keep-input'
import { useActionState, useEffect, useRef, useState, useTransition } from 'react'
import { addSection, createArrangement, deleteArrangement, makeDefaultArrangement, moveSection, removeSection, saveManyLyrics, saveSectionLyrics, setArrangementStatus, type Result } from '../actions'

const btn = 'rounded border border-slate-300 px-2 py-1 text-xs hover:bg-slate-50 disabled:opacity-50'
const input = 'mt-1 block rounded border border-slate-300 px-2 py-1.5 text-sm'
const TYPES = ['intro','verse','pre_chorus','chorus','bridge','instrumental','interlude','vamp','tag','turnaround','outro','ending','other']
export type Section = { id: string; section_type: string; label: string | null; repeat_count: number }
export type Arrangement = { id: string; name: string; key: string | null; bpm: number | null; time_signature: string | null; status: 'draft' | 'approved' | 'archived'; is_default: boolean; version: number; sections: Section[] }

export type LyricsCtx = { texts: Record<string, string>; show: boolean; canEdit: boolean }

/** One section's lyrics: read-only for readers, a small editor for music managers while storage is on. */
function SectionLyrics({ slug, sectionId, ctx }: { slug: string; sectionId: string; ctx: LyricsCtx }) {
  const saved = ctx.texts[sectionId] ?? ''
  const [text, setText] = useState(saved); const [pending, start] = useTransition(); const [err, setErr] = useState<string | null>(null); const [ok, setOk] = useState(false)
  if (!ctx.show) return null
  if (!ctx.canEdit) return saved ? <p className="mt-1 whitespace-pre-line rounded bg-white p-2 text-sm text-slate-800">{saved}</p> : null
  return (
    <details className="mt-1" open={!!saved}>
      <summary className="cursor-pointer text-xs text-indigo-700">{saved ? 'Lyrics' : 'Add lyrics'}</summary>
      <div className="mt-1 space-y-1">
        <textarea aria-label="Lyrics of this section" value={text} maxLength={4000} rows={Math.min(8, Math.max(3, text.split('\n').length + 1))} onChange={(e) => { setText(e.target.value); setOk(false) }} className="w-full rounded border border-slate-300 px-2 py-1.5 text-sm" />
        <button disabled={pending || text === saved} className={btn} onClick={() => start(async () => { const r = await saveSectionLyrics(slug, sectionId, text); setErr(r.error ?? null); setOk(!r.error) })}>Save lyrics</button>
        {ok && <span role="status" className="ml-2 text-xs text-green-700">Saved.</span>}
        {err && <p role="alert" className="text-xs text-red-700">{err}</p>}
      </div>
    </details>
  )
}
function PasteAll({ slug, sections }: { slug: string; sections: Section[] }) {
  const [text, setText] = useState(''); const [pending, start] = useTransition(); const [msg, setMsg] = useState<string | null>(null)
  const blocks = text.split(/\n\s*\n/).map((b) => b.trim()).filter(Boolean)
  return (
    <details className="rounded border border-slate-200 p-2">
      <summary className="cursor-pointer text-xs text-indigo-700">Paste all the lyrics at once</summary>
      <div className="mt-2 space-y-1">
        <p className="text-xs text-slate-600">Separate verses and choruses with a blank line. Each block fills the next section, in order ({sections.length} {sections.length === 1 ? 'section' : 'sections'} here; sections you leave out keep their words).</p>
        <textarea aria-label="All the lyrics" value={text} rows={8} onChange={(e) => setText(e.target.value)} className="w-full rounded border border-slate-300 px-2 py-1.5 text-sm" />
        <button disabled={pending || !blocks.length} className={btn} onClick={() => { if (blocks.length > sections.length && !confirm(`There are ${blocks.length} blocks but only ${sections.length} sections. The extra blocks will be ignored. Continue?`)) return
          start(async () => { const r = await saveManyLyrics(slug, blocks.slice(0, sections.length).map((b, i) => ({ sectionId: sections[i].id, body: b }))); setMsg(r.error ?? `Filled ${Math.min(blocks.length, sections.length)} sections.`) }) }}>Fill the sections</button>
        {msg && <p role="status" className="text-xs text-slate-700">{msg}</p>}
      </div>
    </details>
  )
}

const QUICK: [string, string][] = [['intro','Intro'],['verse','Verse'],['pre_chorus','Pre-chorus'],['chorus','Chorus'],['bridge','Bridge'],['tag','Tag'],['instrumental','Instrumental'],['outro','Ending']]

function ArrangementCard({ slug, songId, a, lyrics }: { slug: string; songId: string; a: Arrangement; lyrics: LyricsCtx }) {
  const [pending, start] = useTransition(); const [error, setError] = useState<string | null>(null)
  const [type, setType] = useState('verse'); const [label, setLabel] = useState(''); const [repeat, setRepeat] = useState(1)
  const run = (fn: () => Promise<Result>, after?: () => void) => start(async () => { const r = await fn(); setError(r.error ?? null); if (!r.error) after?.() })
  const meta = [a.key && `Key ${a.key}`, a.bpm && `${a.bpm} beats/min`, a.time_signature].filter(Boolean).join(' · ')
  return (
    <li className="space-y-3 rounded-lg border border-slate-200 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div><span className="font-medium">{a.name}</span>
          {a.is_default && <span className="ml-2 rounded bg-emerald-100 px-2 py-0.5 text-xs text-emerald-800">used by default</span>}
          <span className={`ml-2 rounded px-2 py-0.5 text-xs ${a.status === 'approved' ? 'bg-indigo-100 text-indigo-800' : 'bg-amber-100 text-amber-800'}`}>{a.status === 'approved' ? 'ready to use' : a.status === 'archived' ? 'put away' : 'not ready yet'}</span>
          <span className="ml-2 text-xs text-slate-500">{meta}</span></div>
        <div className="flex flex-wrap gap-2">
          {a.status === 'draft' && <button className={btn} disabled={pending} onClick={() => run(() => setArrangementStatus(slug, a.id, 'approved'))}>Mark ready to use</button>}
          {a.status === 'approved' && <button className={btn} disabled={pending} onClick={() => run(() => setArrangementStatus(slug, a.id, 'draft'))}>Mark as not ready</button>}
          {a.status !== 'archived' && !a.is_default && <button className={btn} disabled={pending} onClick={() => run(() => makeDefaultArrangement(slug, songId, a.id))}>Use this one by default</button>}
          {a.status !== 'archived' ? <button className={btn} disabled={pending} onClick={() => run(() => setArrangementStatus(slug, a.id, 'archived'))}>Put away</button>
            : <button className={btn} disabled={pending} onClick={() => run(() => setArrangementStatus(slug, a.id, 'draft'))}>Bring back</button>}
          <button className={btn} disabled={pending} onClick={() => { if (confirm(`Delete the version “${a.name}” and everything in it?`)) run(() => deleteArrangement(slug, a.id)) }}>Delete</button>
        </div>
      </div>
      <ol className="space-y-1">
        {a.sections.map((s, i) => (
          <li key={s.id} className="rounded bg-slate-50 px-3 py-1.5 text-sm"><div className="flex items-center justify-between gap-2">
            <span><span className="mr-2 text-xs text-slate-400">{i + 1}</span><span className="font-medium capitalize">{s.section_type.replace('_', ' ')}</span>
              {s.label && <span className="ml-2 text-slate-600">{s.label}</span>}{s.repeat_count > 1 && <span className="ml-2 text-xs text-slate-500">×{s.repeat_count}</span>}</span>
            <span className="flex gap-1">
              <button aria-label={`Move ${s.section_type} earlier`} className={btn} disabled={pending || i === 0} onClick={() => run(() => moveSection(slug, s.id, -1))}>↑</button>
              <button aria-label={`Move ${s.section_type} later`} className={btn} disabled={pending || i === a.sections.length - 1} onClick={() => run(() => moveSection(slug, s.id, 1))}>↓</button>
              <button aria-label={`Remove ${s.section_type}`} className={btn} disabled={pending} onClick={() => run(() => removeSection(slug, s.id))}>Remove</button>
            </span>
          </div>
          <SectionLyrics slug={slug} sectionId={s.id} ctx={lyrics} />
          </li>
        ))}
        {!a.sections.length && <li className="text-sm text-slate-500">Nothing here yet. Press the buttons below to build the song, in the order it is sung.</li>}
      </ol>
      {lyrics.show && lyrics.canEdit && a.sections.length > 0 && <PasteAll slug={slug} sections={a.sections} />}
      <div className="space-y-2 rounded-lg bg-indigo-50 p-3">
        <p className="text-sm font-medium text-indigo-900">Add the next part of the song — press a button:</p>
        <div className="flex flex-wrap gap-2">
          {QUICK.map(([t, l]) => <button key={t} disabled={pending} className="rounded-full border border-indigo-300 bg-white px-3 py-1.5 text-sm font-medium text-indigo-800 hover:bg-indigo-100 disabled:opacity-50" onClick={() => run(() => addSection(slug, a.id, t, '', 1))}>+ {l}</button>)}
        </div>
        <details>
          <summary className="cursor-pointer text-xs text-indigo-700">More choices (a name for the part, or sing it more than once)</summary>
          <div className="mt-2 flex flex-wrap items-end gap-2">
            <label className="text-xs">Part<select aria-label="Part of the song" value={type} onChange={(e) => setType(e.target.value)} className={input}>{TYPES.map((t) => <option key={t} value={t}>{t.replace('_', ' ')}</option>)}</select></label>
            <label className="text-xs">Name (optional)<input aria-label="Name of this part" value={label} maxLength={100} onChange={(e) => setLabel(e.target.value)} className={input} /></label>
            <label className="text-xs">Times sung<input aria-label="Times sung" type="number" min={1} max={32} value={repeat} onChange={(e) => setRepeat(Number(e.target.value))} className={`${input} w-16`} /></label>
            <button className={btn} disabled={pending} onClick={() => run(() => addSection(slug, a.id, type, label, repeat), () => { setLabel(''); setRepeat(1) })}>Add this part</button>
          </div>
        </details>
      </div>
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
    </li>
  )
}

export function Arrangements({ slug, songId, items, lyrics, songKey, songBpm }: { slug: string; songId: string; items: Arrangement[]; lyrics: LyricsCtx; songKey?: string | null; songBpm?: number | null }) {
  const [state, action] = useActionState(createArrangement.bind(null, slug, songId), undefined)
  const { onSubmit, pending } = useKeepInput(action)
  const formRef = useRef<HTMLFormElement>(null)
  useEffect(() => { if (state?.ok) formRef.current?.reset() }, [state])
  const first = items.length === 0
  return (
    <section className="space-y-3" aria-label="Order of the song">
      <p className="text-sm text-slate-600">Build the song in the order your band plays it: for example Verse, Chorus, Verse, Chorus, Bridge. Your church can keep more than one version (for example “Sunday band” and “Just guitar”).</p>
      <ul className="space-y-3">
        {items.map((a) => <ArrangementCard key={a.id} slug={slug} songId={songId} a={a} lyrics={lyrics} />)}
      </ul>
      <form ref={formRef} onSubmit={onSubmit} className="space-y-2 border-t border-slate-100 pt-3">
        {first ? (
          <>
            <input type="hidden" name="name" value="Main version" /><input type="hidden" name="key" value={songKey ?? ''} /><input type="hidden" name="bpm" value={songBpm ?? ''} />
            <button disabled={pending} className="rounded bg-indigo-600 px-4 py-2 font-medium text-white disabled:opacity-60">{pending ? 'Starting…' : 'Start building the song'}</button>
          </>
        ) : (
          <details>
            <summary className="cursor-pointer text-sm text-indigo-700">Make another version of this song</summary>
            <div className="mt-2 flex flex-wrap items-end gap-2">
              <label className="text-sm">Name of the version<input name="name" required maxLength={100} placeholder="For example: Just guitar" className={input} /></label>
              <label className="text-sm">Key<input name="key" maxLength={3} className={`${input} w-16`} /></label>
              <label className="text-sm">Speed<input name="bpm" type="number" min={20} max={400} className={`${input} w-20`} /></label>
              <button disabled={pending} className="rounded bg-indigo-600 px-3 py-1.5 text-sm font-medium text-white disabled:opacity-60">Add version</button>
            </div>
          </details>
        )}
      </form>
      {state?.error && <p role="alert" className="text-sm text-red-700">{state.error}</p>}
    </section>
  )
}
