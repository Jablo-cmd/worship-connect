/** Shown the instant a menu item is tapped, while the page's data loads. Keeps the menu on screen and the app feeling immediate. */
export default function Loading() {
  return (
    <div className="space-y-4" role="status" aria-label="Loading">
      <div className="h-40 animate-pulse rounded-3xl bg-gradient-to-br from-brand-200 to-brand-100 sm:h-52" />
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
        {Array.from({ length: 8 }).map((_, i) => <div key={i} className="h-32 animate-pulse rounded-2xl bg-white shadow" />)}
      </div>
      <span className="sr-only">Loading…</span>
    </div>
  )
}
