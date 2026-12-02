export const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
export const ROLE_LABEL: Record<string, string> = { leader: 'Leader', assistant: 'Assistant leader', host: 'Host', member: 'Member' }

export type CellRow = {
  cell_id: string; name: string; area: string | null; status: string; meeting_day: number | null; meeting_time: string | null
  approx_lat: number | null; approx_lng: number | null; parent_cell_id: string | null; parent_name: string | null; leaders: string | null
  member_count: number; last_met_on: string | null; meetings_30d: number; needs_attention: boolean; created_at: string
}
export type Summary = {
  total_cells: number; active_cells: number; inactive_cells: number; closed_cells: number; needs_attention: number; reporting_ok: number
  members_in_cells: number; started_90d: number; multiplied_12m: number; meetings_30d: number; avg_attendance_30d: number | null; visitors_30d: number
}
export type TrendRow = {
  month: string; cells_total: number; cells_started: number; multiplications: number; cells_closed: number
  cells_reporting: number; meetings: number; attendance: number; visitors: number
}
export type Access = { can_view: boolean; can_manage: boolean; my_cell_id: string | null }

export const meetingLabel = (day: number | null, time: string | null) =>
  day === null ? 'No regular meeting time' : `${DAYS[day]}s${time ? ` at ${time.slice(0, 5)}` : ''}`

/** Messages for the database's constraint and policy errors on cells. */
export function cellError(e: { message: string; code?: string }): string {
  if (e.code === '42501') return 'You do not have permission to do that.'
  if (e.message.includes('home_cell_members_one_active_uq')) return 'That person is already in another home cell. They must leave it first.'
  if (e.message.includes('home_cells_name_uq')) return 'A home cell with that name already exists.'
  if (e.message.includes('cell is closed')) return 'That home cell is closed.'
  if (e.message.includes('meeting date out of range')) return 'The meeting date cannot be in the future or more than a year ago.'
  if (e.code === '23505') return 'That has already been recorded (for example a report for the same date).'
  if (e.code === '23514') return 'Check the values: numbers must be between 0 and 500 and a location needs both coordinates.'
  return 'Something went wrong. Please try again.'
}
