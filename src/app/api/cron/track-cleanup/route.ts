import { NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { BUCKET } from '@/lib/tracks'

/**
 * Deletes the stored files of removed tracks (M-065 queue). Called daily by the Vercel cron in vercel.json with
 * `Authorization: Bearer $CRON_SECRET`. Uses the service role on the server only. Safe to run twice: a file that is already gone counts as done,
 * a failed deletion is recorded and retried later by the database, and the database refuses to hand out a file whose track is still referenced.
 */
export const dynamic = 'force-dynamic'

export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET, url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!secret || !url || !key) return NextResponse.json({ ok: false, error: 'not_configured' }, { status: 503 })
  if (req.headers.get('authorization') !== `Bearer ${secret}`) return NextResponse.json({ ok: false }, { status: 401 })

  const admin = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } })
  const claimed = await admin.rpc('claim_track_cleanup', { p_limit: 25 })
  // Until M-065 is applied the function does not exist: nothing to do, and not an error worth failing the cron over.
  if (claimed.error?.code === 'PGRST202' || claimed.error?.code === '42883') return NextResponse.json({ ok: true, skipped: 'migration_not_applied' })
  if (claimed.error) return NextResponse.json({ ok: false, error: 'claim_failed' }, { status: 500 })

  let deleted = 0, failed = 0
  for (const row of (claimed.data ?? []) as { id: string; storage_path: string }[]) {
    const removed = await admin.storage.from(BUCKET).remove([row.storage_path])
    const err = removed.error ? removed.error.message : null
    await admin.rpc('complete_track_cleanup', { p_id: row.id, p_error: err })
    if (err) failed++; else deleted++
  }
  return NextResponse.json({ ok: failed === 0, deleted, failed })
}
