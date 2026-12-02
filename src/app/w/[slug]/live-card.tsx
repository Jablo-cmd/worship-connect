'use client'
import { useActionState } from 'react'
import { useKeepInput } from '@/lib/use-keep-input'
import { span } from '@/lib/network'
import { setLive } from './network/actions'

const input = 'mt-1 block rounded border border-slate-300 px-3 py-2 text-sm'

/** The "service live" switch. Leaders turn it on when a service or event starts; it also switches itself off after the chosen hours. */
export function LiveCard({ slug, live, since, title, canSet }: { slug: string; live: boolean; since: string | null; title: string | null; canSet: boolean }) {
  const [on, onAction] = useActionState(setLive.bind(null, slug, true), undefined)
  const [off, offAction] = useActionState(setLive.bind(null, slug, false), undefined)
  const goLive = useKeepInput(onAction), endLive = useKeepInput(offAction)
  return (
    <section aria-labelledby="h-live" className="space-y-2 rounded-xl bg-white p-4 shadow">
      <h2 id="h-live" className="flex items-center gap-2 font-semibold">
        <span className="relative inline-flex h-3 w-3" aria-hidden="true">
          {live && <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-green-400 opacity-75" />}
          <span className={`relative inline-flex h-3 w-3 rounded-full ${live ? 'bg-green-600' : 'bg-slate-300'}`} />
        </span>
        Service status
      </h2>
      <p className={`text-sm ${live ? 'font-medium text-green-700' : 'text-slate-600'}`}>
        {live ? `Live now${title ? ` · ${title}` : ''}${since ? ` · live for ${span(since)}` : ''}` : 'Not live. Your head office (if you are in a network) sees this church as offline.'}
      </p>
      {canSet && !live && (
        <form onSubmit={goLive.onSubmit} className="flex flex-wrap items-end gap-2">
          <label className="text-sm">What is on?<input name="title" maxLength={100} placeholder="e.g. Sunday Service" className={input} /></label>
          <label className="text-sm">Switch off after
            <select name="hours" defaultValue="4" className={input}>{[1, 2, 4, 6, 8, 12].map((h) => <option key={h} value={h}>{h} {h === 1 ? 'hour' : 'hours'}</option>)}</select></label>
          <button disabled={goLive.pending} className="rounded bg-green-700 px-4 py-2 text-sm font-medium text-white disabled:opacity-60">Go live</button>
        </form>
      )}
      {canSet && live && (
        <form onSubmit={endLive.onSubmit}><button disabled={endLive.pending} className="rounded border border-slate-300 px-4 py-2 text-sm hover:bg-slate-50 disabled:opacity-60">End service</button></form>
      )}
      {(on?.error || off?.error) && <p role="alert" className="text-sm text-red-700">{on?.error ?? off?.error}</p>}
    </section>
  )
}
