import { SECTION_LABEL } from '@/lib/services'
import { notice, type LyricRow } from '@/lib/rights'

/** Lyrics grouped by song, in plan order, each song followed by its copyright notice (always shown with the words). */
export function LyricsView({ rows, heading = 'Lyrics' }: { rows: LyricRow[]; heading?: string }) {
  if (!rows.length) return null
  const songs: { key: string; title: string; rows: LyricRow[] }[] = []
  for (const r of rows) {
    const key = `${r.item_position}:${r.song_id}`
    const cur = songs.find((s) => s.key === key)
    if (cur) cur.rows.push(r); else songs.push({ key, title: r.song_title, rows: [r] })
  }
  return (
    <section aria-label={heading} className="space-y-4">
      <h2 className="text-lg font-semibold">{heading}</h2>
      {songs.map((s) => (
        <article key={s.key} className="break-inside-avoid space-y-2 rounded-xl border border-slate-200 bg-white p-4 print:border-slate-400">
          <h3 className="font-semibold">{s.title}</h3>
          {s.rows.map((r, i) => (
            <div key={i}>
              <p className="text-xs font-medium uppercase tracking-wide text-slate-500">{r.label || SECTION_LABEL[r.section_type] || r.section_type}{r.repeat_count > 1 ? ` ×${r.repeat_count}` : ''}</p>
              <p className="whitespace-pre-line text-slate-900">{r.body}</p>
            </div>
          ))}
          <p className="border-t border-slate-100 pt-2 text-xs text-slate-500">{notice(s.rows[0])}</p>
        </article>
      ))}
    </section>
  )
}
