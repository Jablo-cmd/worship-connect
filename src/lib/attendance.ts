/** Attendance scores. The rule lives in the database (M-063); this file only words and colours it. */
export type ScoreRow = {
  membership_id: string; display_name: string; rehearsals: number; counted: number; present: number; late: number; absent: number
  excused: number; not_recorded: number; score: number | null; band: 'new' | 'consistent' | 'steady' | 'irregular' | 'at_risk'; streak: number; recent: string[]
}
export type OverviewRow = { rehearsal_id: string; title: string; starts_at: string; timezone: string; status: string; participants: number; marked: number }

export const BAND: Record<string, { label: string; cls: string; bar: string }> = {
  consistent: { label: 'Consistent', cls: 'bg-emerald-100 text-emerald-800', bar: 'bg-emerald-500' },
  steady: { label: 'Steady', cls: 'bg-sky-100 text-sky-800', bar: 'bg-sky-500' },
  irregular: { label: 'Irregular', cls: 'bg-amber-100 text-amber-800', bar: 'bg-amber-500' },
  at_risk: { label: 'Needs a conversation', cls: 'bg-red-100 text-red-800', bar: 'bg-red-500' },
  new: { label: 'Too early to rate', cls: 'bg-slate-100 text-slate-600', bar: 'bg-slate-300' },
}
export const DOT: Record<string, { cls: string; label: string }> = {
  present: { cls: 'bg-emerald-500', label: 'Present' }, late: { cls: 'bg-amber-400', label: 'Late' }, absent: { cls: 'bg-red-500', label: 'Absent' },
  excused: { cls: 'bg-sky-300', label: 'Excused' }, none: { cls: 'bg-slate-200', label: 'Not marked' },
}
export const SCORING_RULE = 'Present = 100, late = 60, absent = 0. Excused rehearsals and rehearsals where the register was not marked are not counted for or against anyone.'
export const PERIODS = [30, 90, 180, 365] as const
