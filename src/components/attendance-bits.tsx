import { BAND, DOT, SCORING_RULE, type ScoreRow } from '@/lib/attendance'

export function Dots({ recent }: { recent: string[] }) {
  return (
    <span className="inline-flex gap-1" aria-label={`Last ${recent.length} rehearsals: ${recent.map((r) => DOT[r]?.label ?? r).join(', ')}`}>
      {recent.map((r, i) => <span key={i} title={DOT[r]?.label} className={`h-3 w-3 rounded-full ${DOT[r]?.cls ?? 'bg-slate-200'}`} />)}
    </span>
  )
}

export function ScoreBar({ score, band }: { score: number | null; band: string }) {
  return (
    <span className="flex items-center gap-2">
      <span className="h-2 w-24 overflow-hidden rounded bg-slate-100" aria-hidden><span className={`block h-full ${BAND[band]?.bar}`} style={{ width: `${score ?? 0}%` }} /></span>
      <span className="w-9 text-right font-semibold tabular-nums">{score ?? '–'}</span>
    </span>
  )
}

/** A person's own attendance, in words they can act on. */
export function MyAttendanceCard({ row, days }: { row: ScoreRow | undefined; days: number }) {
  return (
    <section aria-labelledby="h-myatt" className="space-y-2 rounded-xl bg-white p-4 shadow">
      <h2 id="h-myatt" className="font-semibold">My rehearsal attendance <span className="text-xs font-normal text-slate-500">last {days} days</span></h2>
      {!row || row.rehearsals === 0 ? <p className="text-sm text-slate-600">No rehearsals yet in this period.</p> : (
        <>
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-3xl font-bold text-indigo-700">{row.score ?? '–'}<span className="text-sm font-normal text-slate-500"> / 100</span></span>
            <span className={`rounded px-2 py-0.5 text-xs font-medium ${BAND[row.band]?.cls}`}>{BAND[row.band]?.label}</span>
            {row.streak > 1 && <span className="text-sm text-slate-700">🔥 {row.streak} in a row</span>}
            <Dots recent={row.recent} />
          </div>
          <p className="text-xs text-slate-600">{row.present} present · {row.late} late · {row.absent} absent · {row.excused} excused{row.not_recorded > 0 && ` · ${row.not_recorded} not marked yet`}</p>
        </>
      )}
      <p className="text-xs text-slate-500">{SCORING_RULE}</p>
    </section>
  )
}
