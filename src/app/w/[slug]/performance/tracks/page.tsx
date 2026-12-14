import Link from 'next/link'
import { getWorkspace } from '@/lib/workspace'
import { KINDS, fmtDur, fmtSize, type Track } from '@/lib/tracks'
import { TrackRow } from '../forms'
import { PreviewButton, TrackUploader } from './uploader'
import { uploadsEnabled, UPLOADS_PAUSED_MESSAGE } from '@/lib/upload-switch'

export default async function TrackLibrary({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const { supabase, ws } = await getWorkspace(slug)
  const org = ws.organisation_id
  const [t, manage] = await Promise.all([
    supabase.from('tracks').select('id,title,artist,kind,musical_key,bpm,notes,storage_path,mime_type,size_bytes,duration_seconds,status,created_at').eq('organisation_id', org).eq('status', 'ready').order('title').limit(600),
    supabase.rpc('my_track_access', { p_org: org }),
  ])
  const tracks = (t.data ?? []) as Track[]
  const canManage = manage.data === true
  const uploadsOn = uploadsEnabled()
  const total = tracks.reduce((n, x) => n + x.size_bytes, 0)
  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <Link href={`/w/${slug}/performance`} className="text-sm text-indigo-700">← Performance</Link>
          <h1 className="text-xl font-semibold">Track library</h1>
          <p className="text-sm text-slate-600">{tracks.length} {tracks.length === 1 ? 'track' : 'tracks'} · {fmtSize(total)} of 2 GB used</p>
        </div>
      </div>
      {canManage ? (uploadsOn ? <TrackUploader org={org} /> : <p role="status" className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900">{UPLOADS_PAUSED_MESSAGE}</p>) : <p className="rounded-xl bg-white p-4 text-sm text-slate-600 shadow">Your music director or band director uploads and manages tracks. You can preview them here.</p>}
      {tracks.length === 0 ? <p className="rounded-xl bg-white p-4 text-sm text-slate-600 shadow">No tracks yet.</p> : (
        <ul className="space-y-2">
          {tracks.map((x) => (
            <li key={x.id} className="rounded-xl bg-white p-3 shadow">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="truncate font-medium">{x.title}</p>
                  <p className="text-xs text-slate-600">{KINDS[x.kind] ?? x.kind} · {fmtDur(x.duration_seconds)} · {fmtSize(x.size_bytes)}{x.musical_key ? ` · Key ${x.musical_key}` : ''}{x.bpm ? ` · ${x.bpm} BPM` : ''}{x.artist ? ` · ${x.artist}` : ''}</p>
                </div>
                <PreviewButton path={x.storage_path} mime={x.mime_type} />
              </div>
              <TrackRow slug={slug} track={x} canManage={canManage} />
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
