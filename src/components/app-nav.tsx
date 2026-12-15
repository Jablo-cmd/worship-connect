'use client'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { Icon } from '@/components/icons'
import { Magnetic } from '@/components/magnetic'

type Sub = { href: string; label: string; icon: string; hint: string; leader?: boolean }
type Section = { key: string; label: string; icon: string; grad: string; soft: string; base: string; match: string[]; subs: Sub[]; leader?: boolean }

/** Two-level menu. Level 1: the six places you go. Level 2: what you can do there, shown directly underneath. Each place has its own colour. */
function sections(): Section[] {
  return [
    { key: 'home', label: 'Home', icon: 'home', grad: 'from-cyan-400 to-blue-600', soft: 'bg-cyan-50 text-cyan-800', base: '', match: [''], subs: [] },
    { key: 'rehearsals', label: 'Rehearsals', icon: 'mic', grad: 'from-rose-500 to-orange-400', soft: 'bg-rose-50 text-rose-800', base: 'rehearsals', match: ['rehearsals', 'register', 'director'], subs: [
      { href: 'rehearsals', label: 'Rehearsals', icon: 'calendar', hint: 'Practice times and your replies' },
      { href: 'register', label: 'Attendance', icon: 'clipboard', hint: 'Who came, who was late' },
      { href: 'director', label: 'Director', icon: 'chart', hint: 'Replies and what needs attention', leader: true },
    ] },
    { key: 'music', label: 'Music', icon: 'music', grad: 'from-violet-600 to-fuchsia-400', soft: 'bg-violet-50 text-violet-800', base: 'songs', match: ['songs', 'services', 'performance', 'schedule'], subs: [
      { href: 'songs', label: 'Songs', icon: 'note', hint: 'Our song library' },
      { href: 'services', label: 'Services', icon: 'book', hint: 'Plan a Sunday' },
      { href: 'performance', label: 'Performance', icon: 'stage', hint: 'Go live with tracks' },
      { href: 'schedule', label: 'When I serve', icon: 'calendar', hint: 'My turns' },
    ] },
    { key: 'spaces', label: 'Spaces', icon: 'chat', grad: 'from-teal-500 to-cyan-300', soft: 'bg-teal-50 text-teal-800', base: 'spaces', match: ['spaces', 'd'], subs: [
      { href: 'spaces', label: 'All spaces', icon: 'chat', hint: 'Chat, pings and meetings' },
    ] },
    { key: 'people', label: 'People', icon: 'users', grad: 'from-amber-500 to-yellow-300', soft: 'bg-amber-50 text-amber-800', base: 'members', match: ['directory', 'teams', 'members', 'invitations', 'structure', 'network', 'cells'], leader: true, subs: [
      { href: 'members', label: 'People', icon: 'users', hint: 'Everyone in the group' },
      { href: 'teams', label: 'Teams', icon: 'star', hint: 'Choir, band, tech…' },
      { href: 'directory', label: 'Contact list', icon: 'id', hint: 'Phones and emails' },
      { href: 'invitations', label: 'Invite people', icon: 'mail', hint: 'Bring someone in' },
      { href: 'structure', label: 'Set-up', icon: 'gear', hint: 'Departments and roles' },
      { href: 'network', label: 'Network', icon: 'network', hint: 'Linked churches' },
    ] },
    { key: 'me', label: 'Me', icon: 'user', grad: 'from-sky-500 to-indigo-400', soft: 'bg-sky-50 text-sky-800', base: 'me', match: ['me', 'notifications'], subs: [
      { href: 'me', label: 'My details', icon: 'user', hint: 'Voice part, instruments, contact' },
      { href: 'notifications', label: 'Notifications', icon: 'bell', hint: 'Everything sent to me' },
    ] },
  ]
}

export function AppNav({ slug, leader }: { slug: string; leader: boolean }) {
  const path = usePathname() ?? ''
  const seg = path.replace(`/w/${slug}`, '').split('/').filter(Boolean)[0] ?? ''
  const all = sections().filter((s) => !s.leader || leader)
  const current = all.find((s) => s.match.includes(seg)) ?? all[0]
  const subs = current.subs.filter((s) => !s.leader || leader)
  return (
    <>
      <nav aria-label="Main menu" className="ws-scroll -mx-2 mt-3 flex gap-1.5 overflow-x-auto px-2 pb-3 pt-1">
        {all.map((s) => {
          const on = s.key === current.key
          return (
            <Magnetic key={s.key} radius={80} pull={0.4} max={10}>
              <Link href={`/w/${slug}${s.base ? `/${s.base}` : ''}`} aria-current={on ? 'page' : undefined}
                className={`group relative flex min-h-[3.25rem] min-w-[4.75rem] flex-col items-center justify-center gap-1 rounded-2xl px-3 py-1.5 text-[0.8rem] font-semibold ${on ? 'bg-white/15 text-white ring-1 ring-white/25' : 'text-white/75 hover:bg-white/10 hover:text-white'}`}>
                <span className={`grid h-8 w-8 place-items-center rounded-xl bg-gradient-to-br ${s.grad} text-white shadow-lg shadow-black/30 transition-transform group-hover:scale-110 group-hover:-rotate-6 ${on ? 'ws-glow' : ''}`}><Icon name={s.icon} size={18} /></span>
                <span>{s.label}</span>
                {on && <span className="absolute -bottom-1.5 h-1 w-8 rounded-full bg-gold-400" />}
              </Link>
            </Magnetic>
          )
        })}
      </nav>
      {subs.length > 0 && (
        <nav aria-label={`${current.label} menu`} className="ws-scroll -mx-2 flex items-center gap-2 overflow-x-auto px-2 pb-3 pt-0.5">
          <span className={`hidden shrink-0 items-center gap-1.5 rounded-full bg-gradient-to-r ${current.grad} px-3 py-1.5 text-xs font-bold uppercase tracking-wider text-white shadow sm:inline-flex`}><Icon name={current.icon} size={14} />{current.label}</span>
          {subs.map((s) => {
            const on = path === `/w/${slug}/${s.href}` || path.startsWith(`/w/${slug}/${s.href}/`)
            return (
              <Magnetic key={s.href} radius={60} pull={0.3} max={8}>
                <Link href={`/w/${slug}/${s.href}`} title={s.hint} aria-current={on ? 'page' : undefined}
                  className={`flex min-h-10 shrink-0 items-center gap-2 whitespace-nowrap rounded-full px-4 py-2 text-sm font-semibold ${on ? `bg-gradient-to-r ${current.grad} text-white shadow-lg shadow-black/30` : 'bg-white/10 text-white/85 ring-1 ring-white/10 hover:bg-white/20 hover:text-white'}`}>
                  <Icon name={s.icon} size={16} />{s.label}
                </Link>
              </Magnetic>
            )
          })}
        </nav>
      )}
    </>
  )
}
