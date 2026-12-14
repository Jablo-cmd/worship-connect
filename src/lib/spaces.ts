/** Shared types and wording for spaces (rooms), chat, pings and meetings. The database decides who may do what; this only formats. */

export type SpaceRow = {
  id: string; kind: 'public' | 'group'; name: string; description: string | null; icon: string | null
  member_count: number; my_role: string | null; last_message_at: string | null; unread: number; open_meetings: number
}
export type Person = { membership_id: string; display_name: string; craft: string | null; title: string | null; role: string | null }
export type ChatMessage = { id: string; sender_membership_id: string; body: string; created_at: string; edited_at: string | null; deleted_at: string | null }
export type Meeting = { id: string; title: string; room_code: string; started_by_membership_id: string | null; started_at: string; ended_at: string | null }
export type PingRow = {
  id: string; space_id: string | null; from_membership_id: string; to_membership_id: string; message: string | null; urgent: boolean
  status: 'sent' | 'acknowledged'; response: 'on_it' | 'need_a_minute' | 'cannot_now' | null; created_at: string; acknowledged_at: string | null
}
export type Announcement = { id: string; space_id: string | null; title: string; body: string; important: boolean; pinned: boolean; author_membership_id: string | null; created_at: string; expires_at: string | null }

export const PING_REPLIES = [
  { key: 'on_it', label: 'On it', cls: 'bg-emerald-600 text-white' },
  { key: 'need_a_minute', label: 'Need a minute', cls: 'bg-amber-500 text-white' },
  { key: 'cannot_now', label: "Can't right now", cls: 'bg-slate-600 text-white' },
] as const
export const PING_REPLY_LABEL: Record<string, string> = { on_it: 'On it', need_a_minute: 'Needs a minute', cannot_now: "Can't right now" }

/** One-tap messages for live problems; the sender can still type their own. */
export const QUICK_PINGS = [
  'Monitor is cutting out',
  'Feedback on stage, please check',
  'No signal on my channel',
  'Come to front of house',
  'Need more in my monitor',
  'Check the stage input',
  'Starting in 5 minutes',
]

/** Suggestions when giving someone a title inside a group (free text is also allowed). */
export const TITLE_SUGGESTIONS = [
  'FOH Engineer', 'Monitor Engineer', 'Stage Engineer', 'Lighting', 'Broadcast / Streaming', 'Stage Manager',
  'Lead Vocal', 'Background Vocal', 'Soprano lead', 'Alto lead', 'Tenor lead', 'Bass lead',
  'Keys', 'Lead Guitar', 'Bass Guitar', 'Drums',
]

const base = (process.env.NEXT_PUBLIC_MEETING_BASE_URL || 'https://meet.jit.si').replace(/\/$/, '')
/** Address of a meeting room. The code is unguessable and only people who can read the space ever see it. */
export function meetingUrl(code: string, name: string, audioOnly: boolean) {
  const hash = [`userInfo.displayName=${JSON.stringify(name)}`, 'config.prejoinPageEnabled=false', audioOnly ? 'config.startWithVideoMuted=true' : 'config.startWithVideoMuted=false'].join('&')
  return `${base}/worshipconnect-${code}#${hash}`
}

export function spaceError(error: { message: string; code?: string }): string {
  if (error.code === '42501') return 'You do not have permission to do that.'
  if (error.code === '54000' || error.message.includes('throttled')) return 'Slow down a little and try again in a minute.'
  if (error.message.includes('too_many_meetings')) return 'There are already many meetings open here. End one first.'
  if (error.message.includes('last_moderator')) return 'A group needs at least one moderator.'
  if (error.code === '23505') return 'A group with that name already exists.'
  if (error.code === '23514') return 'Check the text: it cannot be empty or too long.'
  return 'Something went wrong. Please try again.'
}

export function timeAgo(iso: string, now = Date.now()) {
  const s = Math.max(0, Math.round((now - new Date(iso).getTime()) / 1000))
  if (s < 45) return 'just now'
  if (s < 3600) return `${Math.round(s / 60)} min ago`
  if (s < 86400) return `${Math.round(s / 3600)} h ago`
  return new Date(iso).toLocaleDateString()
}
