'use client'
import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { createClient } from '@/lib/supabase/browser'
import { BUCKET, KINDS, MAX_BYTES, audioMime, fmtSize, trackError } from '@/lib/tracks'

type Row = { name: string; state: 'waiting' | 'working' | 'done' | 'failed'; note?: string }

function readDuration(file: File): Promise<number | null> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file)
    const a = new Audio()
    const done = (v: number | null) => { URL.revokeObjectURL(url); resolve(v) }
    a.preload = 'metadata'
    a.onloadedmetadata = () => done(Number.isFinite(a.duration) ? Math.round(a.duration) : null)
    a.onerror = () => done(null)
    setTimeout(() => done(null), 8000)
    a.src = url
  })
}

export function TrackUploader({ org }: { org: string }) {
  const router = useRouter()
  const [kind, setKind] = useState('backing')
  const [rights, setRights] = useState(false)
  const [rows, setRows] = useState<Row[]>([])
  const [busy, setBusy] = useState(false)
  const set = (i: number, patch: Partial<Row>) => setRows((r) => r.map((x, j) => (j === i ? { ...x, ...patch } : x)))

  async function upload(files: File[]) {
    const supabase = createClient()
    setBusy(true)
    setRows(files.map((f) => ({ name: f.name, state: 'waiting' as const })))
    for (let i = 0; i < files.length; i++) {
      const f = files[i]
      set(i, { state: 'working' })
      const mime = audioMime(f)
      if (!mime) { set(i, { state: 'failed', note: 'Not a supported audio file (MP3, M4A, WAV, OGG, AAC, FLAC).' }); continue }
      if (f.size > MAX_BYTES) { set(i, { state: 'failed', note: `Larger than 50 MB (${fmtSize(f.size)}).` }); continue }
      const duration = await readDuration(f)
      const title = f.name.replace(/\.[^.]+$/, '').replace(/[_]+/g, ' ').trim().slice(0, 200) || 'Untitled'
      const reg = await supabase.rpc('register_track', { p_org: org, p_filename: f.name, p_mime: mime, p_size: f.size, p_title: title, p_kind: kind, p_duration: duration, p_rights_confirmed: rights })
      const row = (Array.isArray(reg.data) ? reg.data[0] : reg.data) as { track_id: string; storage_path: string } | null
      if (reg.error || !row) { set(i, { state: 'failed', note: reg.error ? trackError(reg.error) : 'Could not register the file.' }); continue }
      const up = await supabase.storage.from(BUCKET).upload(row.storage_path, f, { contentType: mime, upsert: false })
      if (up.error) { set(i, { state: 'failed', note: trackError({ message: up.error.message }) }); continue }
      const fin = await supabase.rpc('finish_track', { p_track: row.track_id })
      if (fin.error) { set(i, { state: 'failed', note: trackError(fin.error) }); continue }
      set(i, { state: 'done' })
    }
    setBusy(false)
    router.refresh()
  }

  return (
    <div className="rounded-xl bg-white p-4 shadow">
      <h2 className="font-semibold">Upload tracks</h2>
      <p className="text-sm text-slate-600">MP3, M4A, WAV, OGG, AAC or FLAC, up to 50 MB each. Pick several at once.</p>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <label className="text-sm">These are
          <select value={kind} onChange={(e) => setKind(e.target.value)} className="mt-1 block w-full rounded border border-slate-300 px-3 py-2 text-sm">
            {Object.entries(KINDS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select></label>
        <label className="flex items-start gap-2 text-sm sm:mt-6">
          <input type="checkbox" checked={rights} onChange={(e) => setRights(e.target.checked)} className="mt-1" />
          <span>I confirm our organisation has the right to use these recordings (we own them, made them, or hold a licence).</span></label>
      </div>
      <input type="file" multiple accept="audio/*,.mp3,.m4a,.wav,.ogg,.aac,.flac" disabled={busy || !rights}
        onChange={(e) => { const fs = Array.from(e.target.files ?? []); e.target.value = ''; if (fs.length) void upload(fs) }}
        className="mt-3 block w-full text-sm file:mr-3 file:rounded file:border-0 file:bg-indigo-600 file:px-4 file:py-2 file:text-white disabled:opacity-50" />
      {!rights && <p className="mt-1 text-xs text-slate-500">Tick the box above to enable uploading.</p>}
      {rows.length > 0 && (
        <ul className="mt-3 space-y-1 text-sm" aria-live="polite">
          {rows.map((r, i) => (
            <li key={i} className="flex gap-2"><span>{r.state === 'done' ? '✅' : r.state === 'failed' ? '⚠️' : r.state === 'working' ? '⏳' : '·'}</span>
              <span className="min-w-0 truncate">{r.name}</span>{r.note && <span className="text-red-700">{r.note}</span>}</li>
          ))}
        </ul>
      )}
    </div>
  )
}

export function PreviewButton({ path, mime }: { path: string; mime: string }) {
  const [src, setSrc] = useState<string>()
  const [err, setErr] = useState(false)
  const [busy, setBusy] = useState(false)
  if (src) return <audio controls autoPlay src={src} className="h-8 w-56" />
  return (
    <button disabled={busy} className="rounded border border-slate-300 px-2 py-1 text-xs hover:bg-slate-50" onClick={async () => {
      setBusy(true)
      const { data, error } = await createClient().storage.from(BUCKET).download(path)
      setBusy(false)
      if (error || !data) { setErr(true); return }
      setSrc(URL.createObjectURL(new Blob([data], { type: mime })))
    }}>{err ? 'Could not load' : busy ? 'Loading…' : '▶ Preview'}</button>
  )
}
