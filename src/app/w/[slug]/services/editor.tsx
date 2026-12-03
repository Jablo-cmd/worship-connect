'use client'
import { useActionState, useEffect, useRef, useState, useTransition } from 'react'
import { useKeepInput } from '@/lib/use-keep-input'
import { ITEM_LABEL, ITEM_TYPES, SECTION_LABEL, minutes, type EditItem, type EditSection, type EditSong } from '@/lib/services'
import {
  addItem, addSong, cancelService, completeService, deleteService, moveItem, publish, removeItem, removeSection, restoreService,
  updateItem, updateSection, updateService, updateSongDetails, addSongMusician, removeSongMusician,
} from './actions'

const input = 'mt-1 block w-full rounded border border-slate-300 px-3 py-2 text-sm'
const btn = 'rounded bg-indigo-600 px-4 py-2 text-sm font-medium text-white disabled:opacity-60'
const ghost = 'rounded border border-slate-300 px-2 py-1 text-xs hover:bg-slate-50 disabled:opacity-50'
type Person = { id: string; display_name: string }
export type SongMusician = { id: string; membership_id: string; position_id: string; name: string; number?: string; instrument: string }

/** Who plays this song and on what. Shown on the song's card so it is never hidden inside a menu. */
function Musicians({ slug, id, songId, rows, people, positions, canEdit }: { slug: string; id: string; songId: string; rows: SongMusician[]; people: Person[]; positions: { id: string; name: string }[]; canEdit: boolean }) {
  const [pending, start] = useTransition(); const [err, setErr] = useState<string | null>(null)
  const [who, setWho] = useState(''); const [what, setWhat] = useState('')
  return (
    <div className="mt-2 rounded-lg bg-slate-50 p-2 text-sm">
      <p className="font-medium text-slate-700">Musicians for this song</p>
      <ul className="mt-1 flex flex-wrap gap-2">
        {rows.map((m) => (
          <li key={m.id} className="flex items-center gap-1 rounded-full bg-white px-3 py-1 shadow-sm">
            <span><strong>{m.name}</strong>{m.number && <span className="ml-1 font-mono text-xs text-slate-500">{m.number}</span>} · {m.instrument}</span>
            {canEdit && <button aria-label={`Remove ${m.name} (${m.instrument})`} disabled={pending} className="ml-1 font-bold text-slate-500" onClick={() => start(async () => setErr((await removeSongMusician(slug, id, m.id)).error ?? null))}>×</button>}
          </li>
        ))}
        {!rows.length && <li className="text-slate-500">No one chosen yet.</li>}
      </ul>
      {canEdit && (
        <div className="mt-2 flex flex-wrap items-end gap-2">
          <label className="text-xs">Who<select aria-label="Person" value={who} onChange={(e) => setWho(e.target.value)} className="mt-1 block rounded border border-slate-300 px-2 py-1.5 text-sm"><option value="">Choose a person…</option>{people.map((p) => <option key={p.id} value={p.id}>{p.display_name}</option>)}</select></label>
          <label className="text-xs">Plays or sings<select aria-label="Instrument or voice" value={what} onChange={(e) => setWhat(e.target.value)} className="mt-1 block rounded border border-slate-300 px-2 py-1.5 text-sm"><option value="">Choose an instrument…</option>{positions.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
          <button disabled={pending || !who || !what} className={btn} onClick={() => start(async () => { const r = await addSongMusician(slug, id, songId, who, what); setErr(r.error ?? null); if (!r.error) { setWho(''); setWhat('') } })}>Add musician</button>
        </div>
      )}
      {positions.length === 0 && canEdit && <p className="mt-1 text-xs text-amber-800">No instruments have been set up yet. Add them under “Positions” on the Services page (for example Piano, Drums, Lead vocal).</p>}
      {err && <p role="alert" className="text-xs text-red-700">{err}</p>}
    </div>
  )
}

function Msg({ state }: { state?: { error?: string; ok?: boolean } }) {
  return (<>{state?.error && <p role="alert" className="text-sm text-red-700">{state.error}</p>}{state?.ok && <p role="status" className="text-sm text-green-700">Saved.</p>}</>)
}

export function HeaderForm({ slug, id, title, description, startsLocal, hours }: { slug: string; id: string; title: string; description: string; startsLocal: string; hours: number }) {
  const [state, action] = useActionState(updateService.bind(null, slug, id), undefined)
  const { onSubmit, pending } = useKeepInput(action)
  return (
    <details className="rounded-xl bg-white p-4 shadow">
      <summary className="cursor-pointer font-semibold">Name, date and time of this service</summary>
      <form onSubmit={onSubmit} className="mt-3 space-y-3">
        <div className="grid gap-3 sm:grid-cols-3">
          <label className="text-sm sm:col-span-3">Title<input name="title" required maxLength={200} defaultValue={title} className={input} /></label>
          <label className="text-sm">Date and time it starts<input name="starts_local" type="datetime-local" required defaultValue={startsLocal} className={input} /></label>
          <label className="text-sm">How long (hours)<input name="duration_hours" type="number" step="0.25" min="0.25" max="12" defaultValue={hours} className={input} /></label>
        </div>
        <label className="block text-sm">Description<textarea name="description" maxLength={2000} rows={2} defaultValue={description} className={input} /></label>
        <Msg state={state} />
        <button disabled={pending} className={btn}>Save</button>
      </form>
    </details>
  )
}

export function AddItemForms({ slug, id, library }: { slug: string; id: string; library: { id: string; title: string; original_artist: string | null; default_key: string | null }[] }) {
  const [songState, songAction] = useActionState(addSong.bind(null, slug, id), undefined)
  const [itemState, itemAction] = useActionState(addItem.bind(null, slug, id), undefined)
  const song = useKeepInput(songAction), item = useKeepInput(itemAction)
  const songRef = useRef<HTMLFormElement>(null), itemRef = useRef<HTMLFormElement>(null)
  useEffect(() => { if (songState?.ok) songRef.current?.reset() }, [songState])
  useEffect(() => { if (itemState?.ok) itemRef.current?.reset() }, [itemState])
  return (
    <div className="grid gap-3 md:grid-cols-2">
      <form ref={songRef} onSubmit={song.onSubmit} className="space-y-2 rounded-xl bg-white p-4 shadow">
        <h3 className="font-semibold">Add a song to this service</h3>
        <label className="block text-sm">Choose a song from your song list
          <select name="song_id" required defaultValue="" className={input}><option value="" disabled>Press here and choose…</option>
            {library.map((s) => <option key={s.id} value={s.id}>{s.title}{s.original_artist ? ` (${s.original_artist})` : ''}{s.default_key ? ` · ${s.default_key}` : ''}</option>)}</select></label>
        <p className="text-xs text-slate-500">The song’s usual key, speed and parts are copied in. You can change them for this service only.</p>
        <Msg state={songState} />
        <button disabled={song.pending} className={btn}>Add this song</button>
      </form>
      <form ref={itemRef} onSubmit={item.onSubmit} className="space-y-2 rounded-xl bg-white p-4 shadow">
        <h3 className="font-semibold">Add a prayer, reading or other item</h3>
        <div className="grid gap-2 sm:grid-cols-2">
          <label className="text-sm">What is it?<select name="item_type" defaultValue="prayer" className={input}>{ITEM_TYPES.map((t) => <option key={t} value={t}>{ITEM_LABEL[t]}</option>)}</select></label>
          <label className="text-sm">Name<input name="title" required maxLength={200} className={input} placeholder="For example: Opening prayer" /></label>
        </div>
        <label className="block text-sm">Who does what, or anything to remember (optional)<input name="instructions" maxLength={1000} className={input} /></label>
        <Msg state={itemState} />
        <button disabled={item.pending} className={btn}>Add to the service</button>
      </form>
    </div>
  )
}

function SectionRow({ slug, id, s, locked }: { slug: string; id: string; s: EditSection; locked: boolean }) {
  const [pending, start] = useTransition(); const [err, setErr] = useState<string | null>(null)
  const [rep, setRep] = useState(String(s.repeat_count)); const [notes, setNotes] = useState(s.notes ?? '')
  const save = () => start(async () => setErr((await updateSection(slug, id, s.id, Number(rep), notes)).error ?? null))
  return (
    <li className="flex flex-wrap items-center gap-2 py-1 text-sm">
      <span className="w-28 font-medium">{s.label || SECTION_LABEL[s.section_type]}</span>
      <label className="text-xs text-slate-600">×<input aria-label={`Repeats of ${s.label || s.section_type}`} type="number" min={1} max={32} value={rep} disabled={locked} onChange={(e) => setRep(e.target.value)} onBlur={save} className="ml-1 w-14 rounded border border-slate-300 px-2 py-1" /></label>
      <input aria-label="Section note" value={notes} maxLength={500} disabled={locked} placeholder="note, for example: sing softly" onChange={(e) => setNotes(e.target.value)} onBlur={save} className="min-w-0 flex-1 rounded border border-slate-300 px-2 py-1 text-xs" />
      {!locked && <button disabled={pending} className={ghost} onClick={() => start(async () => setErr((await removeSection(slug, id, s.id)).error ?? null))}>Remove</button>}
      {err && <span role="alert" className="w-full text-xs text-red-700">{err}</span>}
    </li>
  )
}

export function ItemEditor({ slug, id, item, song, sections, songTitle, leaderName, people, canEdit, index, count, musicians = [], positions = [] }:
  { slug: string; id: string; item: EditItem; song?: EditSong; sections: EditSection[]; songTitle?: string; leaderName?: string; people: Person[]; canEdit: boolean; index: number; count: number; musicians?: SongMusician[]; positions?: { id: string; name: string }[] }) {
  const [pending, start] = useTransition(); const [err, setErr] = useState<string | null>(null)
  const [itemState, itemAction] = useActionState(updateItem.bind(null, slug, id, item.id), undefined)
  const [songState, songAction] = useActionState(updateSongDetails.bind(null, slug, id, song?.id ?? ''), undefined)
  const it = useKeepInput(itemAction), sg = useKeepInput(songAction)
  const people_ = <>{<option value="">(nobody)</option>}{people.map((p) => <option key={p.id} value={p.id}>{p.display_name}</option>)}</>
  return (
    <li className="rounded-xl bg-white p-3 shadow">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <span className="font-mono text-sm text-slate-500">{index + 1}.</span>{' '}
          <span className="font-semibold">{song ? songTitle ?? item.title : item.title}</span>
          {!song && <span className="ml-2 rounded bg-slate-100 px-2 py-0.5 text-xs text-slate-600">{ITEM_LABEL[item.item_type]}</span>}
          {song && <span className="ml-2 text-sm text-slate-700">Key <strong>{song.performance_key ?? '–'}</strong>{song.bpm ? ` · ${song.bpm} bpm` : ''}{song.time_signature ? ` · ${song.time_signature}` : ''}</span>}
          {item.planned_duration_seconds !== null && <span className="ml-2 text-xs text-slate-500">{minutes(item.planned_duration_seconds)} min</span>}
          {(song ? false : leaderName) && <span className="ml-2 text-sm text-slate-600">· {leaderName}</span>}
        </div>
        {canEdit && (
          <div className="flex gap-1">
            <button aria-label="Move up" disabled={pending || index === 0} className={ghost} onClick={() => start(async () => setErr((await moveItem(slug, id, item.id, -1)).error ?? null))}>↑</button>
            <button aria-label="Move down" disabled={pending || index === count - 1} className={ghost} onClick={() => start(async () => setErr((await moveItem(slug, id, item.id, 1)).error ?? null))}>↓</button>
            <button disabled={pending} className={ghost} onClick={() => { if (confirm(`Remove "${item.title}" from this service?`)) start(async () => setErr((await removeItem(slug, id, item.id)).error ?? null)) }}>Remove</button>
          </div>
        )}
      </div>
      {err && <p role="alert" className="text-sm text-red-700">{err}</p>}
      {item.instructions && <p className="mt-1 text-sm text-slate-700">{item.instructions}</p>}
      {song && <Musicians slug={slug} id={id} songId={song.id} rows={musicians} people={people} positions={positions} canEdit={canEdit} />}
      <details className="mt-1">
        <summary className="cursor-pointer text-sm text-indigo-700">{canEdit ? 'Change key, leader or notes' : 'Details'}</summary>
        <div className="mt-2 space-y-3">
          {song && (
            <form onSubmit={sg.onSubmit} className="space-y-2 rounded-lg bg-slate-50 p-3">
              <div className="grid gap-2 sm:grid-cols-4">
                <label className="text-sm">Key<input name="performance_key" defaultValue={song.performance_key ?? ''} disabled={!canEdit} maxLength={3} className={input} placeholder="G" /></label>
                <label className="text-sm">Speed<input name="bpm" type="number" min={20} max={400} defaultValue={song.bpm ?? ''} disabled={!canEdit} className={input} /></label>
                <label className="text-sm">Beat pattern<input name="time_signature" defaultValue={song.time_signature ?? ''} disabled={!canEdit} maxLength={5} className={input} placeholder="4/4" /></label>
                <label className="text-sm">Capo<input name="capo" type="number" min={0} max={12} defaultValue={song.capo ?? ''} disabled={!canEdit} className={input} /></label>
              </div>
              <div className="grid gap-2 sm:grid-cols-2">
                <label className="text-sm">Who leads this song?<select name="lead" defaultValue={song.lead_membership_id ?? ''} disabled={!canEdit} className={input}>{people_}</select></label>
                <label className="text-sm">Note for this service<input name="notes" defaultValue={song.notes ?? ''} disabled={!canEdit} maxLength={500} className={input} /></label>
              </div>
              <Msg state={songState} />
              {canEdit && <button disabled={sg.pending} className={btn}>Save song changes</button>}
            </form>
          )}
          {song && sections.length > 0 && (
            <div>
              <p className="text-sm font-medium">Parts of the song for this service</p>
              <ul className="divide-y divide-slate-100">{sections.map((s) => <SectionRow key={s.id} slug={slug} id={id} s={s} locked={!canEdit} />)}</ul>
            </div>
          )}
          <form onSubmit={it.onSubmit} className="space-y-2 rounded-lg bg-slate-50 p-3">
            <div className="grid gap-2 sm:grid-cols-3">
              {!song && <label className="text-sm sm:col-span-3">Title<input name="title" required defaultValue={item.title} disabled={!canEdit} maxLength={200} className={input} /></label>}
              <label className="text-sm">Minutes planned<input name="minutes" type="number" min={0} max={240} defaultValue={minutes(item.planned_duration_seconds) ?? ''} disabled={!canEdit} className={input} /></label>
              {!song && <label className="text-sm">Who leads it?<select name="leader" defaultValue={item.leader_membership_id ?? ''} disabled={!canEdit} className={input}>{people_}</select></label>}
              {item.item_type === 'scripture' && <label className="text-sm">Reference<input name="scripture_reference" defaultValue={item.scripture_reference ?? ''} disabled={!canEdit} maxLength={200} className={input} placeholder="John 3:16-21" /></label>}
            </div>
            <label className="block text-sm">Instructions<input name="instructions" defaultValue={item.instructions ?? ''} disabled={!canEdit} maxLength={1000} className={input} /></label>
            <Msg state={itemState} />
            {canEdit && <button disabled={it.pending} className={btn}>Save</button>}
          </form>
        </div>
      </details>
    </li>
  )
}

export function PublishPanel({ slug, id, status, revision, pending: unpublished, canPublish, canDelete, reason }:
  { slug: string; id: string; status: string; revision: number; pending: boolean; canPublish: boolean; canDelete: boolean; reason: string | null }) {
  const [pubState, pubAction] = useActionState(publish.bind(null, slug, id), undefined)
  const [canState, canAction] = useActionState(cancelService.bind(null, slug, id), undefined)
  const pub = useKeepInput(pubAction), can = useKeepInput(canAction)
  const [busy, start] = useTransition(); const [err, setErr] = useState<string | null>(null)
  if (!canPublish && !canDelete) return null
  return (
    <section aria-labelledby="h-pub" className="space-y-3 rounded-xl border border-indigo-200 bg-indigo-50 p-4">
      <h2 id="h-pub" className="font-semibold">Share with the church</h2>
      <p className="text-sm text-slate-700">
        {status === 'draft' && revision === 0 && 'The church cannot see this service yet. Press the green button when the plan is ready.'}
        {status === 'draft' && revision > 0 && `Restored from cancellation. Members still see it as cancelled until you publish again.`}
        {status === 'published' && !unpublished && `The church sees this plan. Nothing new to send.`}
        {status === 'published' && unpublished && `You changed the plan. The church still sees the older one until you press the green button.`}
        {status === 'cancelled' && `Cancelled${reason ? `: ${reason}` : ''}. Members see it as cancelled.`}
        {status === 'completed' && 'This service is completed and can no longer be changed.'}
      </p>
      {canPublish && (status === 'draft' || (status === 'published' && unpublished)) && (
        <form onSubmit={pub.onSubmit} className="space-y-2">
          <label className="block text-sm">{revision === 0 ? 'Note for the record (optional)' : 'What changed? (optional, the church will read this)'}<input name="summary" maxLength={500} className={input} /></label>
          {revision > 0 && <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="minor" /> Small change: do not tell people</label>}
          <Msg state={pubState} />
          <button disabled={pub.pending} className="rounded bg-green-700 px-4 py-2 text-sm font-medium text-white disabled:opacity-60">{revision === 0 ? 'Show this plan to the church' : 'Send the changes to the church'}</button>
        </form>
      )}
      <div className="flex flex-wrap items-start gap-3">
        {canPublish && status === 'published' && <button disabled={busy} className={ghost} onClick={() => { if (confirm('Mark this service as completed? It will be locked.')) start(async () => setErr((await completeService(slug, id)).error ?? null)) }}>Mark completed</button>}
        {canPublish && status === 'cancelled' && <button disabled={busy} className={ghost} onClick={() => start(async () => setErr((await restoreService(slug, id)).error ?? null))}>Restore as draft</button>}
        {canDelete && status === 'draft' && revision === 0 && <button disabled={busy} className="rounded border border-red-300 px-2 py-1 text-xs text-red-800 hover:bg-red-50" onClick={() => { if (confirm('Delete this draft? This cannot be undone.')) start(async () => setErr((await deleteService(slug, id))?.error ?? null)) }}>Delete draft</button>}
        {canPublish && (status === 'draft' || status === 'published') && (
          <form onSubmit={can.onSubmit} className="flex flex-wrap items-center gap-2">
            <input name="reason" maxLength={300} placeholder="Reason (shown to members)" className="rounded border border-slate-300 px-2 py-1 text-xs" />
            <button disabled={can.pending} className="rounded border border-red-300 px-2 py-1 text-xs text-red-800 hover:bg-red-50" onClick={(e) => { if (!confirm('Cancel this service? Members will see that it is cancelled.')) e.preventDefault() }}>Cancel service</button>
          </form>
        )}
      </div>
      {(err || canState?.error) && <p role="alert" className="text-sm text-red-700">{err ?? canState?.error}</p>}
    </section>
  )
}
