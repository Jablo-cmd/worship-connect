import type { TrendRow } from '@/lib/cells'

const W = 640, H = 170, PAD = { l: 34, r: 8, t: 10, b: 24 }
const monthLabel = (iso: string) => new Date(iso + 'T00:00:00Z').toLocaleDateString('en', { month: 'short', timeZone: 'UTC' })

function Bars({ title, rows, pick, unit }: { title: string; rows: TrendRow[]; pick: (r: TrendRow) => number; unit: string }) {
  const max = Math.max(1, ...rows.map(pick))
  const bw = (W - PAD.l - PAD.r) / rows.length
  const y = (v: number) => PAD.t + (H - PAD.t - PAD.b) * (1 - v / max)
  return (
    <figure className="space-y-1">
      <figcaption className="text-sm font-medium">{title}</figcaption>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${title}: ${rows.map((r) => `${monthLabel(r.month)} ${pick(r)}`).join(', ')}`} className="w-full">
        <line x1={PAD.l} x2={W - PAD.r} y1={y(0)} y2={y(0)} stroke="#cbd5e1" />
        <text x={PAD.l - 6} y={y(max) + 4} textAnchor="end" fontSize="10" fill="#475569">{max}</text>
        <text x={PAD.l - 6} y={y(0) + 4} textAnchor="end" fontSize="10" fill="#475569">0</text>
        {rows.map((r, i) => {
          const v = pick(r), x = PAD.l + i * bw
          return (
            <g key={r.month}>
              <rect x={x + bw * 0.15} width={bw * 0.7} y={y(v)} height={y(0) - y(v)} rx="2" fill="#4338ca"><title>{`${monthLabel(r.month)}: ${v} ${unit}`}</title></rect>
              <text x={x + bw / 2} y={H - 8} textAnchor="middle" fontSize="10" fill="#475569">{monthLabel(r.month)}</text>
            </g>
          )
        })}
      </svg>
    </figure>
  )
}

/** Growth of the cell network over the last months. Plain SVG, one series per chart, with a data table for screen readers. */
export function TrendCharts({ rows }: { rows: TrendRow[] }) {
  const grew = rows.reduce((n, r) => n + r.cells_started, 0), mult = rows.reduce((n, r) => n + r.multiplications, 0), closed = rows.reduce((n, r) => n + r.cells_closed, 0)
  return (
    <div className="space-y-4">
      <p className="text-sm text-slate-600">Last {rows.length} months: {grew} {grew === 1 ? 'cell' : 'cells'} started ({mult} by multiplication), {closed} closed.</p>
      <div className="grid gap-6 md:grid-cols-2">
        <Bars title="Home cells (not closed)" rows={rows} pick={(r) => r.cells_total} unit="cells" />
        <Bars title="Total attendance at cell meetings" rows={rows} pick={(r) => r.attendance} unit="people" />
      </div>
      <details className="text-sm">
        <summary className="cursor-pointer text-indigo-700">Show the numbers</summary>
        <div className="overflow-x-auto">
          <table className="mt-2 w-full text-left text-xs">
            <thead><tr className="border-b border-slate-200"><th className="py-1 pr-2">Month</th><th className="pr-2">Cells</th><th className="pr-2">Started</th><th className="pr-2">Multiplied</th><th className="pr-2">Closed</th><th className="pr-2">Cells that met</th><th className="pr-2">Meetings</th><th className="pr-2">Attendance</th><th>Visitors</th></tr></thead>
            <tbody>{rows.map((r) => <tr key={r.month} className="border-b border-slate-100"><td className="py-1 pr-2">{r.month.slice(0, 7)}</td><td>{r.cells_total}</td><td>{r.cells_started}</td><td>{r.multiplications}</td><td>{r.cells_closed}</td><td>{r.cells_reporting}</td><td>{r.meetings}</td><td>{r.attendance}</td><td>{r.visitors}</td></tr>)}</tbody>
          </table>
        </div>
      </details>
    </div>
  )
}
