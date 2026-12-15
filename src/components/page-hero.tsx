import type { ReactNode } from 'react'
import Link from 'next/link'
import { Icon } from '@/components/icons'

const TONES = {
  rose: 'from-rose-600 via-rose-500 to-orange-400',
  violet: 'from-violet-800 via-violet-600 to-fuchsia-500',
  teal: 'from-teal-700 via-teal-500 to-cyan-400',
  navy: 'from-brand-900 via-brand-700 to-accent-600',
  amber: 'from-amber-600 via-amber-500 to-yellow-300',
  sky: 'from-sky-700 via-sky-500 to-indigo-400',
} as const
export type Tone = keyof typeof TONES

/** The coloured banner at the top of a page: icon, title, one plain sentence, optional chips, and an illustration on the right. */
export function PageHero({ tone, icon, title, text, art, compact, children }: { compact?: boolean; tone: Tone; icon: string; title: ReactNode; text?: ReactNode; art?: ReactNode; children?: ReactNode }) {
  return (
    <header className={`relative isolate overflow-hidden rounded-3xl bg-gradient-to-br ${TONES[tone]} text-white shadow-xl shadow-black/15 print:hidden ${compact ? 'p-4 sm:p-5' : 'p-5 sm:p-7'}`}>
      <div aria-hidden className="pointer-events-none absolute -right-10 -top-16 h-56 w-56 rounded-full bg-white/15 blur-2xl" />
      <div aria-hidden className="pointer-events-none absolute -bottom-20 left-1/3 h-48 w-48 rounded-full bg-black/10 blur-2xl" />
      <div className="relative flex items-center gap-4">
        <div className="min-w-0 flex-1">
          <span className="inline-flex items-center gap-2 rounded-full bg-white/20 px-3 py-1 text-xs font-bold uppercase tracking-widest backdrop-blur"><Icon name={icon} size={14} />WorshipSphere</span>
          <h1 className={`mt-3 font-extrabold leading-tight text-white ${compact ? 'text-2xl sm:text-3xl' : 'text-2xl sm:text-4xl'}`}>{title}</h1>
          {text && <p className="mt-2 max-w-xl text-sm text-white/90 sm:text-base">{text}</p>}
          {children && <div className="mt-4 flex flex-wrap gap-2">{children}</div>}
        </div>
        {art && <div className="hidden w-56 shrink-0 sm:block md:w-72 lg:w-80">{art}</div>}
      </div>
    </header>
  )
}

/** A small white-on-colour chip for the hero (counts, status). */
export function HeroChip({ icon, children }: { icon?: string; children: ReactNode }) {
  return <span className="inline-flex items-center gap-1.5 rounded-full bg-white/20 px-3 py-1.5 text-sm font-semibold backdrop-blur">{icon && <Icon name={icon} size={15} />}{children}</span>
}

/** Rotating accent colours so lists of cards are not all the same grey-white. */
export const TINTS = [
  { grad: 'from-rose-500 to-orange-400', soft: 'bg-rose-50', ring: 'hover:ring-rose-300' },
  { grad: 'from-violet-600 to-fuchsia-400', soft: 'bg-violet-50', ring: 'hover:ring-violet-300' },
  { grad: 'from-teal-500 to-cyan-300', soft: 'bg-teal-50', ring: 'hover:ring-teal-300' },
  { grad: 'from-amber-500 to-yellow-300', soft: 'bg-amber-50', ring: 'hover:ring-amber-300' },
  { grad: 'from-sky-500 to-indigo-400', soft: 'bg-sky-50', ring: 'hover:ring-sky-300' },
  { grad: 'from-emerald-500 to-lime-300', soft: 'bg-emerald-50', ring: 'hover:ring-emerald-300' },
] as const

/** Gradient icon tile used at the start of cards and rows. */
export function IconTile({ name, i = 0, size = 44 }: { name: string; i?: number; size?: number }) {
  const t = TINTS[i % TINTS.length]
  return <span className={`grid shrink-0 place-items-center rounded-2xl bg-gradient-to-br ${t.grad} text-white shadow-md shadow-black/15`} style={{ width: size, height: size }}><Icon name={name} size={Math.round(size * 0.5)} /></span>
}

/** A button-style link that sits on a hero banner. */
export function HeroLink({ href, icon, children, ...rest }: { href: string; icon?: string; children: ReactNode; 'data-testid'?: string }) {
  return <Link href={href} {...rest} className="inline-flex h-10 items-center gap-2 rounded-full bg-white px-4 text-sm font-bold text-slate-900 shadow-md hover:bg-white/90">{icon && <Icon name={icon} size={16} />}{children}</Link>
}
