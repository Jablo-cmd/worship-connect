export const POSITION_CATEGORIES = ['vocal', 'instrument', 'technical', 'leadership', 'other'] as const
export const CATEGORY_LABEL: Record<string, string> = { vocal: 'Vocals', instrument: 'Instruments', technical: 'Technical', leadership: 'Leadership', other: 'Other' }
export const VOCAL_PARTS = ['lead', 'soprano', 'alto', 'tenor', 'bass', 'harmony', 'backing', 'other'] as const

export type Position = { id: string; name: string; category: string; archived_at: string | null }
export type Assignment = {
  id: string; service_id: string; position_id: string; slot_number: number; team_id: string | null; membership_id: string | null; vocal_part: string | null
  call_time: string | null; instructions: string | null; response_status: string; invited_at: string | null; responded_at: string | null
  responded_by_membership_id: string | null; conflict_acknowledged_at: string | null
}
export type Conflict = { type: 'double_booked'; service: string; starts_at: string; status: string } | { type: 'unavailable'; from: string; to: string }
export type ScheduleRow = {
  assignment_id: string; service_id: string; service_title: string; starts_at: string; ends_at: string; timezone: string; service_status: string
  position_name: string; vocal_part: string | null; call_time: string | null; instructions: string | null; response_status: string; invited_at: string
}
export type RosterRow = { position_name: string; category: string; slot_number: number; person_name: string; vocal_part: string | null; call_time: string | null; response_status: string }
export type Unavailability = { id: string; membership_id: string; starts_on: string; ends_on: string }

/** "Awaiting reply" is shown for pending: silence is never treated as a yes. */
export const STATUS: Record<string, { text: string; cls: string }> = {
  pending: { text: 'Awaiting reply', cls: 'bg-amber-100 text-amber-800' },
  accepted: { text: 'Confirmed', cls: 'bg-green-100 text-green-800' },
  tentative: { text: 'Maybe', cls: 'bg-sky-100 text-sky-800' },
  declined: { text: 'Declined', cls: 'bg-red-100 text-red-800' },
}

export function describeConflict(c: Conflict): string {
  if (c.type === 'double_booked') return `already booked for "${c.service}" at the same time`
  return c.from === c.to ? `unavailable on ${c.from}` : `unavailable from ${c.from} to ${c.to}`
}

export function rosterError(e: { message: string; code?: string }): string {
  if (e.message.includes('service_assignments_person_uq')) return 'That person already holds this position on this service.'
  if (e.message.includes('positions_name_uq')) return 'A position with that name already exists.'
  if (e.message.includes('invalid_state')) return 'Not possible right now: invitations and replies need a published service that is not cancelled or completed.'
  if (e.code === '42501') return 'You do not have permission to do that (or the service is cancelled or completed, so it is locked).'
  if (e.code === '23514') return 'Check the values. The end date cannot be before the start date, and a person must be an active member.'
  if (e.code === '23505') return 'That already exists.'
  return 'Something went wrong. Please try again.'
}
