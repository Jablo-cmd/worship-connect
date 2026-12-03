'use client'
import { useKeepInput } from '@/lib/use-keep-input'
import { useActionState, useState, useTransition } from 'react'
import { SongFields, type SongValues } from '../song-fields'
import { addTag, removeTag, setSongArchived, updateRights, updateSong, type Result } from '../actions'

const btn = 'rounded border border-slate-300 px-2 py-1 text-xs hover:bg-slate-50 disabled:opacity-50'
const input = 'mt-1 block w-full rounded border border-slate-300 px-3 py-2 text-sm'
const primary = 'rounded bg-indigo-600 px-4 py-2 text-sm font-medium text-white disabled:opacity-60'

export function MetaEditor({ slug, songId, values, archived }: { slug: string; songId: string; values: SongValues; archived: boolean }) {
  const [state, action] = useActionState(updateSong.bind(null, slug, songId), undefined)
  const { onSubmit, pending } = useKeepInput(action)
  const [p, start] = useTransition(); const [err, setErr] = useState<string | null>(null)
  return (
    <form onSubmit={onSubmit} className="space-y-3">
            <SongFields v={values} showStatus={!archived} />
      {state?.error && <p role="alert" className="text-sm text-red-700">{state.error}</p>}
      {state?.ok && <p role="status" className="text-sm text-emerald-700">Saved.</p>}
      {err && <p role="alert" className="text-sm text-red-700">{err}</p>}
      <div className="flex gap-2">
        <button disabled={pending} className={primary}>Save these details</button>
        <button type="button" className={btn} disabled={p}
          onClick={() => { if (!archived && !confirm('Put this song away? It will be hidden from your song list. You can bring it back at any time.')) return; start(async () => setErr((await setSongArchived(slug, songId, !archived)).error ?? null)) }}>
          {archived ? 'Bring this song back' : 'Put this song away'}</button>
      </div>
    </form>
  )
}

export function TagEditor({ slug, songId, tags, suggestions }: { slug: string; songId: string; tags: { id: string; name: string }[]; suggestions: string[] }) {
  const [pending, start] = useTransition(); const [name, setName] = useState(''); const [error, setError] = useState<string | null>(null)
  const run = (fn: () => Promise<Result>) => start(async () => { const r = await fn(); setError(r.error ?? null) })
  return (
    <section className="space-y-3" aria-label="Labels">
      <p className="text-sm text-slate-600">Labels help you find songs later, for example “Christmas”, “Hymn” or “Slow”.</p>
      <ul className="flex flex-wrap gap-2">
        {tags.map((t) => (
          <li key={t.id} className="flex items-center gap-1 rounded-full bg-indigo-50 px-3 py-1 text-xs text-indigo-800">{t.name}
            <button aria-label={`Remove label ${t.name}`} disabled={pending} className="font-bold" onClick={() => run(() => removeTag(slug, songId, t.id))}>×</button></li>
        ))}
        {!tags.length && <li className="text-sm text-slate-500">No labels yet.</li>}
      </ul>
      <div className="flex flex-wrap gap-2">
        <input aria-label="New label" list="tag-suggestions" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} placeholder="Type a label" className="rounded border border-slate-300 px-3 py-1.5 text-sm" />
        <datalist id="tag-suggestions">{suggestions.map((s) => <option key={s} value={s} />)}</datalist>
        <button disabled={pending || !name.trim()} className={btn} onClick={() => start(async () => { const r = await addTag(slug, songId, name); setError(r.error ?? null); if (!r.error) setName('') })}>Add label</button>
      </div>
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
    </section>
  )
}

const BASES: [string, string][] = [['unknown', 'I do not know yet'], ['original_work', 'Written by our own church'], ['public_domain', 'Public domain (no one owns it any more)'], ['licensed_ccli', 'We have a CCLI licence'], ['licensed_other', 'We have another licence'], ['permission_granted', 'The owner gave us permission']]
export type RightsValues = { rights_basis: string; copyright_holder: string | null; copyright_year: number | null; publisher: string | null; licence_reference: string | null; attribution_text: string | null; restrictions: string | null }

export function RightsEditor({ slug, songId, values }: { slug: string; songId: string; values: RightsValues }) {
  const [state, action] = useActionState(updateRights.bind(null, slug, songId), undefined)
  const { onSubmit, pending } = useKeepInput(action)
  return (
    <form onSubmit={onSubmit} className="space-y-3">
      <p className="text-sm text-slate-600">Tell us why your church is allowed to use this song. Choose the nearest answer. Fellowship Divine does not check this for you; it is your church’s own record. You must fill this in before the words of the song can be stored.</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="text-sm sm:col-span-2">How are we allowed to use this song?
          <select name="rights_basis" defaultValue={values.rights_basis} className={input}>{BASES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
        <label className="text-sm">Who owns the song?<input name="copyright_holder" maxLength={200} defaultValue={values.copyright_holder ?? ''} className={input} /></label>
        <label className="text-sm">Year it was written<input name="copyright_year" type="number" min={1000} max={2200} defaultValue={values.copyright_year ?? ''} className={input} /></label>
        <label className="text-sm">Publisher (optional)<input name="publisher" maxLength={200} defaultValue={values.publisher ?? ''} className={input} /></label>
        <label className="text-sm">Licence number (optional)<input name="licence_reference" maxLength={200} defaultValue={values.licence_reference ?? ''} className={input} /></label>
        <label className="text-sm sm:col-span-2">Credit line to show with the words (optional)<input name="attribution_text" maxLength={500} defaultValue={values.attribution_text ?? ''} className={input} /></label>
        <label className="text-sm sm:col-span-2">Anything we must not do with it (optional)<textarea name="restrictions" rows={2} maxLength={1000} defaultValue={values.restrictions ?? ''} className={input} /></label>
      </div>
      {state?.error && <p role="alert" className="text-sm text-red-700">{state.error}</p>}
      {state?.ok && <p role="status" className="text-sm text-emerald-700">Saved.</p>}
      <button disabled={pending} className={primary}>Save copyright</button>
    </form>
  )
}
