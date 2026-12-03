'use client'
import { useKeepInput } from '@/lib/use-keep-input'
import { useActionState, useEffect } from 'react'
import { useRouter } from 'next/navigation'
import { createSong } from './actions'

const input = 'mt-1 block w-full rounded border border-slate-300 px-3 py-2 text-sm'

/** Three boxes and one button. Everything else (tempo, copyright, lyrics…) is filled in on the next page, step by step. */
export function NewSongForm({ slug }: { slug: string }) {
  const router = useRouter()
  const [state, action] = useActionState(createSong.bind(null, slug), undefined)
  const { onSubmit, pending } = useKeepInput(action)
  useEffect(() => { if (state?.ok && state.id) router.push(`/w/${slug}/songs/${state.id}`) }, [state, router, slug])
  return (
    <form onSubmit={onSubmit} className="space-y-3 rounded-xl border-2 border-indigo-200 bg-white p-4 shadow">
      <h2 className="font-semibold">Add a new song</h2>
      <div className="grid gap-3 sm:grid-cols-3">
        <label className="text-sm sm:col-span-3">Song title (required)<input name="title" required maxLength={200} placeholder="For example: Amazing Grace" className={input} /></label>
        <label className="text-sm sm:col-span-3">Who wrote or sings it? (optional)<input name="original_artist" maxLength={200} className={input} /></label>
        <label className="text-sm">Key we sing it in (required)<input name="default_key" required maxLength={3} placeholder="G" className={input} /></label>
        <label className="text-sm">Beat pattern (required)<input name="default_time_signature" required maxLength={5} defaultValue="4/4" className={input} /></label>
        <label className="text-sm">Speed (optional)<input name="default_bpm" type="number" min={20} max={400} placeholder="72" className={input} /></label>
      </div>
      {state?.error && <p role="alert" className="text-sm text-red-700">{state.error}</p>}
      <button disabled={pending} className="rounded bg-indigo-600 px-4 py-2 font-medium text-white disabled:opacity-60">{pending ? 'Adding…' : 'Add this song'}</button>
      <p className="text-xs text-slate-500">Next you will be taken to the song to add the order, copyright and words, one step at a time. Every song must have its key, beat pattern and words.</p>
    </form>
  )
}
