'use client'
import { useActionState, useEffect, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { useKeepInput } from '@/lib/use-keep-input'
import { TITLE_SUGGESTIONS } from '@/lib/spaces'
import { addTeam, archiveAnnouncement, archiveSpace, postAnnouncement, removeSpaceMember, setSpaceMember, createSpace } from './actions'

const input = 'mt-1 block w-full rounded border border-slate-300 px-3 py-2 text-sm'
const btn = 'rounded bg-indigo-600 px-4 py-2 text-sm font-medium text-white disabled:opacity-60'
const ghost = 'rounded border border-slate-300 px-2 py-1 text-xs hover:bg-slate-50 disabled:opacity-50'

export function NewSpaceForm({ slug }: { slug: string }) {
  const router = useRouter()
  const [state, action] = useActionState(createSpace.bind(null, slug), undefined)
  const { onSubmit, pending } = useKeepInput(action)
  useEffect(() => { if (state?.ok && state.id) router.push(`/w/${slug}/spaces/${state.id}`) }, [state, router, slug])
  return (
    <details className="rounded-xl bg-white p-4 shadow">
      <summary className="cursor-pointer font-semibold">Start a new group</summary>
      <form onSubmit={onSubmit} className="mt-3 grid gap-3 sm:grid-cols-4">
        <label className="text-sm sm:col-span-2">Name<input name="name" required maxLength={60} className={input} placeholder="e.g. Strings, Choir, Lighting crew" /></label>
        <label className="text-sm">Icon (emoji)<input name="icon" maxLength={8} className={input} placeholder="🎻" /></label>
        <label className="text-sm sm:col-span-4">What it is for<input name="description" maxLength={300} className={input} /></label>
        {state?.error && <p role="alert" className="text-sm text-red-700 sm:col-span-4">{state.error}</p>}
        <div className="sm:col-span-4"><button disabled={pending} className={btn}>Create group</button></div>
      </form>
    </details>
  )
}

export function AnnouncementForm({ slug, space, label }: { slug: string; space: string | null; label: string }) {
  const [state, action] = useActionState(postAnnouncement.bind(null, slug, space), undefined)
  const { onSubmit, pending } = useKeepInput(action)
  return (
    <details className="rounded-xl bg-white p-4 shadow">
      <summary className="cursor-pointer font-semibold">{label}</summary>
      <form onSubmit={onSubmit} className="mt-3 space-y-3">
        <label className="block text-sm">Heading<input name="title" required maxLength={120} className={input} /></label>
        <label className="block text-sm">Message<textarea name="body" required maxLength={4000} rows={3} className={input} /></label>
        <div className="flex flex-wrap gap-4 text-sm">
          <label className="flex items-center gap-2"><input type="checkbox" name="important" value="yes" /> Important</label>
          <label className="flex items-center gap-2"><input type="checkbox" name="pinned" value="yes" /> Keep at the top</label>
        </div>
        {state?.error && <p role="alert" className="text-sm text-red-700">{state.error}</p>}
        {state?.ok && <p role="status" className="text-sm text-emerald-700">Posted.</p>}
        <button disabled={pending} className={btn}>Post announcement</button>
      </form>
    </details>
  )
}

export function ArchiveAnnouncement({ slug, id, space }: { slug: string; id: string; space: string | null }) {
  const [p, t] = useTransition()
  return <button disabled={p} onClick={() => t(async () => { await archiveAnnouncement(slug, id, space) })} className={ghost}>Remove</button>
}

export function ManageSpace({ slug, space, people, candidates, teams, canArchive }: {
  slug: string; space: string; people: { id: string; name: string; title: string | null; moderator: boolean }[]
  candidates: { id: string; name: string }[]; teams: { id: string; name: string }[]; canArchive: boolean
}) {
  const router = useRouter()
  const [st, act] = useActionState(setSpaceMember.bind(null, slug, space), undefined)
  const [st2, act2] = useActionState(addTeam.bind(null, slug, space), undefined)
  const a = useKeepInput(act), b = useKeepInput(act2)
  const [p, t] = useTransition()
  const [err, setErr] = useState('')
  return (
    <details className="rounded-xl bg-white p-4 shadow">
      <summary className="cursor-pointer font-semibold">Members and titles</summary>
      <p className="mt-2 text-sm text-slate-600">Give each person a title in this group (for example Monitor Engineer). Pings can then be sent straight to that title.</p>
      <ul className="mt-3 divide-y divide-slate-100 text-sm">
        {people.map((m) => (
          <li key={m.id} className="flex items-center justify-between gap-2 py-2">
            <span>{m.name}{m.title && <span className="ml-2 rounded bg-indigo-50 px-2 py-0.5 text-xs text-indigo-800">{m.title}</span>}{m.moderator && <span className="ml-2 text-xs text-slate-500">moderator</span>}</span>
            <button disabled={p} className={ghost} onClick={() => t(async () => { const r = await removeSpaceMember(slug, space, m.id); if (r.error) setErr(r.error); else router.refresh() })}>Remove</button>
          </li>
        ))}
      </ul>
      {err && <p role="alert" className="mt-2 text-sm text-red-700">{err}</p>}
      <form onSubmit={a.onSubmit} className="mt-4 grid gap-3 border-t border-slate-100 pt-3 sm:grid-cols-4">
        <label className="text-sm sm:col-span-2">Person<select name="membership" required defaultValue="" className={input}><option value="" disabled>Choose…</option>{candidates.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
        <label className="text-sm">Title<input name="title" list="title-suggestions" maxLength={60} className={input} placeholder="e.g. FOH Engineer" /></label>
        <label className="flex items-end gap-2 pb-2 text-sm"><input type="checkbox" name="moderator" value="yes" /> Moderator</label>
        <datalist id="title-suggestions">{TITLE_SUGGESTIONS.map((x) => <option key={x} value={x} />)}</datalist>
        {st?.error && <p role="alert" className="text-sm text-red-700 sm:col-span-4">{st.error}</p>}
        <div className="sm:col-span-4"><button disabled={a.pending} className={btn}>Add or update</button></div>
      </form>
      {teams.length > 0 && (
        <form onSubmit={b.onSubmit} className="mt-3 flex flex-wrap items-end gap-3 border-t border-slate-100 pt-3">
          <label className="text-sm">Add a whole team<select name="team" required defaultValue="" className={input}><option value="" disabled>Choose a team…</option>{teams.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
          <button disabled={b.pending} className={btn}>Add team</button>
          {st2?.error && <p role="alert" className="text-sm text-red-700">{st2.error}</p>}
          {st2?.ok && <p role="status" className="text-sm text-emerald-700">Added {st2.count ?? 0} new {st2.count === 1 ? 'person' : 'people'}.</p>}
        </form>
      )}
      {canArchive && <button disabled={p} className="mt-4 text-sm text-red-700 underline" onClick={() => { if (confirm('Archive this group? Its chat will be hidden.')) t(async () => { const r = await archiveSpace(slug, space); if (r.error) setErr(r.error); else router.push(`/w/${slug}/spaces`) }) }}>Archive this group</button>}
    </details>
  )
}
