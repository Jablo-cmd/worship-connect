import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { BUCKET } from '@/lib/tracks'
import { HEADER_BYTES, validateAudioHeader, audioMessage, MIME_FOR } from '@/lib/audio-validate'

/**
 * Server-side check of an uploaded track, then finish_track. It re-reads the real stored bytes (not the browser's claim) and applies
 * the same header rules the browser used. It runs as the signed-in user, so the database still decides who may finish what.
 * Limit: until finish_track is restricted to this route in a later migration, a hand-made client could still call it directly.
 */
export async function POST(req: Request) {
  const supabase = await createClient()
  const { data: auth } = await supabase.auth.getUser()
  if (!auth.user) return NextResponse.json({ ok: false, message: 'Please sign in again.' }, { status: 401 })
  const body = (await req.json().catch(() => null)) as { track?: string } | null
  if (!body?.track || !/^[0-9a-f-]{36}$/.test(body.track)) return NextResponse.json({ ok: false, message: 'Bad request.' }, { status: 400 })

  const { data: t } = await supabase.from('tracks').select('id,storage_path,size_bytes,mime_type,status').eq('id', body.track).maybeSingle()
  const track = t as { id: string; storage_path: string; size_bytes: number; mime_type: string; status: string } | null
  if (!track || track.status !== 'uploading') return NextResponse.json({ ok: false, message: 'This upload is not waiting to be finished.' }, { status: 409 })

  const reject = async (message: string) => { await supabase.rpc('archive_track', { p_track: track.id }); return NextResponse.json({ ok: false, message }, { status: 422 }) }
  const { data: signed } = await supabase.storage.from(BUCKET).createSignedUrl(track.storage_path, 60)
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

  const { error } = await supabase.rpc('finish_track', { p_track: track.id })
  if (error) return NextResponse.json({ ok: false, message: 'Could not finish the upload. Please try again.' }, { status: 422 })
  return NextResponse.json({ ok: true })
}
