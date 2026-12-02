export type NetInfo = {
  group_name: string | null; my_role: 'headquarters' | 'branch' | null; hq_name: string | null; branch_count: number
  can_view: boolean; can_manage: boolean; can_set_live: boolean
}
export type NetRow = {
  organisation_id: string; church_name: string; is_headquarters: boolean; church_status: string; members: number; cells_active: number
  cells_needing_attention: number; cells_total: number; is_live: boolean; live_title: string | null; live_since: string | null
  live_until: string | null; last_live_at: string | null
}
export type NetCell = {
  organisation_id: string; church_name: string; name: string; area: string | null; status: string; approx_lat: number | null; approx_lng: number | null
  member_count: number; last_met_on: string | null; needs_attention: boolean; created_at: string
}
export type LiveStatus = { is_live: boolean; title: string | null; live_since: string | null; live_until: string | null }
export type BranchInvite = { id: string; label: string; status: string; expires_at: string; accepted_organisation_id: string | null; created_at: string }

/** "2 h 5 min", "35 min", "3 days": compact, time-zone-free durations (the page refreshes itself, so these stay current). */
export function span(fromIso: string, to = new Date()): string {
  const mins = Math.max(0, Math.round((to.getTime() - new Date(fromIso).getTime()) / 60000))
  if (mins < 1) return 'just now'
  if (mins < 60) return `${mins} min`
  if (mins < 60 * 24) return `${Math.floor(mins / 60)} h${mins % 60 ? ` ${mins % 60} min` : ''}`
  const d = Math.floor(mins / 1440); return `${d} ${d === 1 ? 'day' : 'days'}`
}

export function networkError(e: { message: string; code?: string }): string {
  if (e.message.includes('already_in_network')) return 'This church is already in a network.'
  if (e.message.includes('has_branches')) return 'Remove every branch first. A head office with branches cannot dissolve its network.'
  if (e.message.includes('too_many_pending')) return 'There are already 20 unused codes. Revoke some first.'
  if (e.message.includes('invalid_name') || e.message.includes('invalid_label')) return 'Enter a name.'
  if (e.code === '42501') return 'That did not work. The code may be wrong, used, expired or revoked, or you may not have permission (only the church Owner can do this).'
  return 'Something went wrong. Please try again.'
}
