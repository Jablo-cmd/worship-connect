'use client'
import { useKeepInput } from '@/lib/use-keep-input'
import { useActionState, useEffect } from 'react'
import { useRouter } from 'next/navigation'
import { createSong } from './actions'
import { SongFields } from './song-fields'

export function NewSongForm({ slug }: { slug: string }) {
  const router = useRouter()
  const [state, action] = useActionState(createSong.bind(null, slug), undefined)
  const { onSubmit, pending } = useKeepInput(action)
  useEffect(() => { if (state?.ok && state.id) router.push(`/w/${slug}/songs/${state.id}`) }, [state, router, slug])
  return (
    <details className="rounded-xl bg-white p-4 shadow">
      <summary className="cursor-pointer font-semibold">Add a song</summary>
      <form onSubmit={onSubmit} className="mt-3 space-y-3">
        <SongFields />
        {state?.error && <p role="alert" className="text-sm text-red-700">{state.error}</p>}
        <button disabled={pending} className="rounded bg-indigo-600 px-4 py-2 font-medium text-white disabled:opacity-60">Create song</button>
      </form>
    </details>
  )
}
