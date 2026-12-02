import { fmtDay, fmtTime } from '@/lib/tz'
import { ITEM_LABEL, SECTION_LABEL, minutes, totalMinutes, type Plan } from '@/lib/services'

/** Read-only rendering of a plan: what members see (the published snapshot) and what is printed. */
export function PlanView({ plan }: { plan: Plan }) {
  const mins = totalMinutes(plan.items)
  return (
    <article className="space-y-4">
      <header className="space-y-1">
        <h2 className="text-2xl font-bold print:text-3xl">{plan.title}</h2>
        <p className="text-slate-700">{fmtDay(plan.starts_at, plan.timezone)} · {fmtTime(plan.starts_at, plan.timezone)} to {fmtTime(plan.ends_at, plan.timezone)}</p>
        {plan.description && <p className="text-sm text-slate-600">{plan.description}</p>}
        {mins > 0 && <p className="text-xs text-slate-500">Planned items total about {mins} min.</p>}
      </header>
      <ol className="space-y-3">
        {plan.items.map((it, i) => (
          <li key={it.id} className="break-inside-avoid rounded-xl border border-slate-200 bg-white p-3 print:border-slate-400">
            <div className="flex flex-wrap items-baseline gap-x-2">
              <span className="font-mono text-sm text-slate-500">{i + 1}.</span>
              <span className="font-semibold">{it.song ? it.song.song_title : it.title}</span>
              {!it.song && <span className="rounded bg-slate-100 px-2 py-0.5 text-xs text-slate-600">{ITEM_LABEL[it.item_type] ?? it.item_type}</span>}
              {it.planned_duration_seconds !== null && <span className="text-xs text-slate-500">{minutes(it.planned_duration_seconds)} min</span>}
              {it.leader_name && <span className="text-sm text-slate-600">· {it.leader_name}</span>}
            </div>
            {it.scripture_reference && <p className="text-sm text-slate-700">{it.scripture_reference}</p>}
            {it.instructions && <p className="text-sm text-slate-700">{it.instructions}</p>}
            {it.song && (
              <div className="mt-1 space-y-1 text-sm">
                <p className="text-slate-700">
                  {it.song.artist && <span>{it.song.artist} · </span>}
                  <span className="font-semibold">Key {it.song.key ?? '–'}</span>
                  {it.song.bpm !== null && <span> · {it.song.bpm} bpm</span>}
                  {it.song.time_signature && <span> · {it.song.time_signature}</span>}
                  {it.song.capo ? <span> · capo {it.song.capo}</span> : null}
                  {it.song.arrangement_name && <span className="text-slate-500"> · {it.song.arrangement_name}</span>}
                </p>
                {it.song.lead_name && <p className="text-slate-600">Led by {it.song.lead_name}</p>}
                {it.song.sections.length > 0 && (
                  <p className="text-slate-700">{it.song.sections.map((s) => `${s.label || SECTION_LABEL[s.section_type] || s.section_type}${s.repeat_count > 1 ? ` ×${s.repeat_count}` : ''}`).join(' → ')}</p>
                )}
                {it.song.sections.some((s) => s.notes) && <ul className="ml-4 list-disc text-slate-600">{it.song.sections.filter((s) => s.notes).map((s, k) => <li key={k}>{s.label || SECTION_LABEL[s.section_type]}: {s.notes}</li>)}</ul>}
                {it.song.notes && <p className="text-slate-600">Note: {it.song.notes}</p>}
              </div>
            )}
          </li>
        ))}
        {!plan.items.length && <li className="text-sm text-slate-600">The programme is empty.</li>}
      </ol>
    </article>
  )
}
