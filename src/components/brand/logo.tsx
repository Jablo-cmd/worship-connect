/**
 * WorshipSphere logo, drawn inline so it works on the sign-in screens without any network request and offline.
 * The mark is a sphere (the ring) holding a sound wave of five voices that rise to one centre.
 *  tone="light": for white / pale backgrounds (navy ring, deep turquoise wave)
 *  tone="dark" : for navy / dark backgrounds (white ring, bright turquoise wave)
 * The same geometry is used for the files in /public/brand (see scripts/brand/build-assets.mjs).
 */
export type BrandTone = 'light' | 'dark'

const BARS: { x: number; h: number }[] = [
  { x: 17, h: 14 }, { x: 24.5, h: 28 }, { x: 32, h: 40 }, { x: 39.5, h: 28 }, { x: 47, h: 14 },
]

export function LogoMark({ size = 32, tone = 'light', className }: { size?: number; tone?: BrandTone; className?: string }) {
  const ring = tone === 'light' ? 'stroke-brand-800' : 'stroke-white'
  const wave = tone === 'light' ? 'stroke-accent-600' : 'stroke-accent-400'
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" fill="none" aria-hidden="true" focusable="false" className={className}>
      <circle cx="32" cy="32" r="27" strokeWidth="3.2" className={ring} />
      {BARS.map((b) => <line key={b.x} x1={b.x} x2={b.x} y1={32 - b.h / 2} y2={32 + b.h / 2} strokeWidth="4.6" strokeLinecap="round" className={wave} />)}
    </svg>
  )
}

const SIZES = { sm: { mark: 24, text: 'text-lg' }, md: { mark: 32, text: 'text-2xl' }, lg: { mark: 52, text: 'text-4xl' } } as const

export function Wordmark({ tone = 'light', className = '' }: { tone?: BrandTone; className?: string }) {
  return (
    <span className={`font-semibold tracking-tight ${className}`}>
      <span className={tone === 'light' ? 'text-brand-800' : 'text-white'}>Worship</span>
      <span className={tone === 'light' ? 'text-accent-700' : 'text-accent-400'}>Sphere</span>
    </span>
  )
}

/** Mark + name, optionally with the tagline. Use `lg` on sign-in screens, `md` on other full-page screens, `sm` in navigation. */
export function BrandLockup({ size = 'md', tone = 'light', tagline = false, className = '' }: { size?: keyof typeof SIZES; tone?: BrandTone; tagline?: boolean; className?: string }) {
  const s = SIZES[size]
  return (
    <div className={`inline-flex flex-col items-center gap-1 ${className}`}>
      <span className="inline-flex items-center gap-2.5">
        <LogoMark size={s.mark} tone={tone} />
        <Wordmark tone={tone} className={s.text} />
      </span>
      {tagline && <span className={`text-xs font-medium tracking-wide ${tone === 'light' ? 'text-slate-500' : 'text-brand-200'}`}>Connect. Rehearse. Worship.</span>}
    </div>
  )
}
