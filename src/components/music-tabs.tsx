import Link from 'next/link'

/** One row of big, plain links that ties the music pages together. `here` highlights the page you are on. */
export function MusicTabs({ slug, here }: { slug: string; here: 'songs' | 'services' | 'rehearsals' | 'schedule' }) {
  const items = [
    { k: 'songs', href: `/w/${slug}/songs`, label: 'Songs', hint: 'Our song library' },
    { k: 'services', href: `/w/${slug}/services`, label: 'Services', hint: 'Plan a Sunday' },
    { k: 'rehearsals', href: `/w/${slug}/rehearsals`, label: 'Rehearsals', hint: 'Practice times' },
    { k: 'schedule', href: `/w/${slug}/schedule`, label: 'When I serve', hint: 'My turns' },
  ] as const
  return (
    <nav aria-label="Music" className="grid grid-cols-2 gap-2 sm:grid-cols-4">
      {items.map((i) => (
        <Link key={i.k} href={i.href} aria-current={i.k === here ? 'page' : undefined}
          className={`rounded-xl px-3 py-2 text-center shadow ${i.k === here ? 'bg-indigo-600 text-white' : 'bg-white text-indigo-700 hover:bg-indigo-50'}`}>
          <span className="block font-semibold">{i.label}</span>
          <span className={`block text-xs ${i.k === here ? 'text-indigo-100' : 'text-slate-500'}`}>{i.hint}</span>
        </Link>
      ))}
    </nav>
  )
}
