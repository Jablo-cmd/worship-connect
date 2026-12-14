import { NextResponse } from 'next/server'
import { createClient as createAdmin } from '@supabase/supabase-js'
import { createClient } from '@/lib/supabase/server'
import { BUCKET } from '@/lib/tracks'
import { HEADER_BYTES, validateAudioHeader, audioMessage, MIME_FOR } from '@/lib/audio-validate'
import { uploadsEnabled, UPLOADS_PAUSED_MESSAGE } from '@/lib/upload-switch'

/**
 * Server-side check of an uploaded track, then finish_track. It re-reads the real stored bytes (not the browser's claim) and applies
 * the same header rules the browser used. It runs as the signed-in user, so the database still decides who may finish what.
 * M-065 closes the direct-call bypass: finish_track refuses any track this route has not marked verified (service role only).
 *
 * FAIL CLOSED: a track only reaches `ready` when every step below succeeds, in order. Any error from mark_track_verified (function missing,
 * permission denied, database down, anything) ends the request with 503 and finish_track is never called. A missing function is NOT read as
 * "M-065 is not applied yet": there is no older, weaker path any more.
 * The upload switch (TRACK_UPLOADS_ENABLED) is checked first; it does not stop direct database RPC calls (see src/lib/upload-switch.ts).
 */
export async function POST(req: Request) {
  try {
    return await handle(req)
  } catch (e) {
    // Anything unexpected (network, storage, a thrown client error) ends here. finish_track is only ever reached at the end of handle().
    console.error('track verification crashed', e instanceof Error ? e.name : 'unknown')
    return NextResponse.json({ ok: false, code: 'verification_unavailable', message: 'Could not check the upload. Please try again later.' }, { status: 503 })
  }
}

async function handle(req: Request) {
  if (!uploadsEnabled()) return NextResponse.json({ ok: false, code: 'uploads_paused', message: UPLOADS_PAUSED_MESSAGE }, { status: 503 })
  const supabase = await createClient()
  const { data: auth } = await supabase.auth.getUser()
  if (!auth.user) return NextResponse.json({ ok: false, message: 'Please sign in again.' }, { status: 401 })
  const body = (await req.json().catch(() => null)) as { track?: string } | null
  if (!body?.track || !/^[0-9a-f-]{36}$/.test(body.track)) return NextResponse.json({ ok: false, message: 'Bad request.' }, { status: 400 })

  const { data: t } = await supabase.from('tracks').select('id,storage_path,size_bytes,mime_type,status').eq('id', body.track).maybeSingle()
  const track = t as { id: string; storage_path: string; size_bytes: number; mime_type: string; status: string } | null
  if (!track || track.status !== 'uploading') return NextResponse.json({ ok: false, message: 'This upload is not waiting to be finished.' }, { status: 409 })

  // An unfinished upload is readable by nobody through storage policies (only ready tracks are), so the server reads it with the service role.
  // That key never leaves the server; the user was authenticated above and the track row was read under their own permissions.
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!key) return NextResponse.json({ ok: false, message: 'Uploads are not configured on the server yet.' }, { status: 503 })
  const admin = createAdmin(process.env.NEXT_PUBLIC_SUPABASE_URL!, key, { auth: { persistSession: false, autoRefreshToken: false } })
  const reject = async (message: string) => { await supabase.rpc('archive_track', { p_track: track.id }); return NextResponse.json({ ok: false, message }, { status: 422 }) }
  const { data: signed } = await admin.storage.from(BUCKET).createSignedUrl(track.storage_path, 60)
  if (!signed) return NextResponse.json({ ok: false, message: 'The uploaded file could not be found. Please upload it again.' }, { status: 422 })
  const r = await fetch(signed.signedUrl, { headers: { Range: `bytes=0-${HEADER_BYTES - 1}` } })
  if (!r.ok) return NextResponse.json({ ok: false, message: 'The uploaded file could not be read. Please upload it again.' }, { status: 422 })
  const total = Number(r.headers.get('content-range')?.split('/')[1] ?? r.headers.get('content-length'))
  const head = new Uint8Array(await r.arrayBuffer())
  if (total !== track.size_bytes) return reject(audioMessage('corrupt'))
  const v = validateAudioHeader(head, total)
  if (!v.ok) return reject(v.message)
  const declared = track.mime_type === 'audio/x-wav' ? 'audio/wav' : track.mime_type
  if (declared !== MIME_FOR[v.info.format]) return reject(audioMessage('unsupported'))

  // Record that the SERVER read these bytes. Service role only. Every failure stops here: the track stays 'uploading' and can be retried or is swept later.
  const marked = await admin.rpc('mark_track_verified', { p_track: track.id, p_format: v.info.format })
  if (marked.error) {
    console.error('mark_track_verified failed', { code: marked.error.code })
    return NextResponse.json({ ok: false, code: 'verification_unavailable', message: 'Could not record the check. Please try again later.' }, { status: 503 })
  }
  const { error } = await supabase.rpc('finish_track', { p_track: track.id })
  if (error) return NextResponse.json({ ok: false, message: 'Could not finish the upload. Please try again.' }, { status: 422 })
  return NextResponse.json({ ok: true })
}
