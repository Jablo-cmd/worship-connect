export const ATTENDANCE = ['present', 'late', 'absent', 'excused'] as const
export const ATTENDANCE_LABEL: Record<string, string> = { present: 'Present', late: 'Late', absent: 'Absent', excused: 'Excused' }
export const NOTE_KINDS = ['note', 'issue', 'decision', 'follow_up'] as const
export const NOTE_LABEL: Record<string, string> = { note: 'Note', issue: 'Issue', decision: 'Decision', follow_up: 'Follow-up' }
export const TASK_STATUS: Record<string, { text: string; cls: string }> = {
  todo: { text: 'To do', cls: 'bg-slate-100 text-slate-700' }, in_progress: { text: 'In progress', cls: 'bg-sky-100 text-sky-800' },
  done: { text: 'Done', cls: 'bg-green-100 text-green-800' }, blocked: { text: 'Stuck', cls: 'bg-red-100 text-red-800' },
}

export type Rehearsal = {
  id: string; team_id: string | null; service_id: string | null; title: string; starts_at: string; ends_at: string; timezone: string; location_text: string | null
  status: string; agenda: string | null; objectives: string | null; instructions: string | null; cancel_reason: string | null; rescheduled_at: string | null
}
export type RAccess = { can_view: boolean; can_manage_org: boolean; manageable_teams: string[]; can_record: boolean }
export type MyRehearsal = { rehearsal_id: string; participant_id: string; title: string; starts_at: string; ends_at: string; timezone: string; location_text: string | null; status: string; team_name: string | null; response_status: string; song_count: number; needs_reconfirmation: boolean }
export type MyTask = { task_id: string; title: string; description: string | null; due_at: string | null; priority: string; status: string; my_status: string; rehearsal_id: string | null; rehearsal_title: string | null; song_title: string | null }
export type SummaryRow = { membership_id: string; display_name: string; rehearsals: number; present: number; late: number; absent: number; excused: number; not_recorded: number }

export function rehearsalError(e: { message: string; code?: string }): string {
  if (e.message.includes('rehearsal_songs_rehearsal_id_song_id_key')) return 'That song is already in the plan.'
  if (e.message.includes('invalid_state')) return 'Not possible right now. Attendance can be recorded once a rehearsal has started, and cancelled rehearsals are locked.'
  if (e.code === '22023') return 'Check who the rehearsal is for: choose a team, a part, people, or the whole organisation.'
  if (e.code === 'PGRST202') return 'This feature is not available yet. Please try again later.'
  if (e.code === '23503') return 'The linked service could not be found.'
  if (e.code === '42501') return 'You do not have permission to do that, or the rehearsal is locked (cancelled or completed).'
  if (e.code === '23505') return 'That already exists.'
  if (e.code === '23514') return 'Check the values. A rehearsal must end after it starts.'
  return 'Something went wrong. Please try again.'
}
