/** Live tracks and performances. The database decides who may do what; this file only words and formats. */
export const BUCKET = 'performance-tracks'
export { MAX_AUDIO_BYTES as MAX_BYTES } from '@/lib/audio-validate'
export const KINDS: Record<string, string> = { backing: 'Backing track', click: 'Click / guide', full_mix: 'Full mix', stem: 'Stem', loop: 'Loop / pad', other: 'Other' }

export type Track = {
  id: string; title: string; artist: string | null; kind: string; musical_key: string | null; bpm: number | null; notes: string | null
  storage_path: string; mime_type: string; size_bytes: number; duration_seconds: number | null; status: 'uploading' | 'ready' | 'archived'; created_at: string
}
export type Perf = { id: string; title: string; service_id: string | null; event_at: string | null; notes: string | null }
export type PerfItem = { id: string; performance_id: string; track_id: string; position: number; cue_note: string | null; auto_next: boolean; gap_seconds: number }

export const fmtDur = (s: number | null | undefined) => (s == null ? '–:––' : `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`)
export const fmtSize = (b: number) => (b >= 1048576 ? `${(b / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`)

/** The type we register and upload with, derived from the file's REAL content (see audio-validate), never its name. */
export { MIME_FOR } from '@/lib/audio-validate'

export function trackError(e: { message: string; code?: string }): string {
  if (e.message.includes('rights_not_confirmed')) return 'Tick the box to confirm your organisation may use these recordings.'
  if (e.message.includes('not_verified')) return 'The server has not checked this file yet. Please upload it again.'
  if (e.message.includes('upload_mismatch')) return 'The uploaded file does not match what was registered. Please upload it again.'
  if (e.message.includes('upload_missing')) return 'The upload did not arrive. Please try again.'
  if (e.message.includes('too_many_items')) return 'A performance can hold up to 100 tracks.'
  if (e.code === '53400' || e.message.includes('quota')) return 'Your track storage is full (500 tracks or 2 GB). Remove tracks you no longer use.'
  if (e.code === '42501') return 'You do not have permission to do that.'
  if (e.code === '23514') return 'Check the details: a title is needed and the file must be an audio file up to 50 MB.'
  if (e.message.toLowerCase().includes('mime') || e.message.toLowerCase().includes('not supported')) return 'Only stereo MP3 and WAV files are supported.'
  if (e.message.toLowerCase().includes('exceeded') || e.message.toLowerCase().includes('too large')) return 'That file is larger than 50 MB.'
  return 'Something went wrong. Please try again.'
}
