'use client'
import { useEffect, useRef, type ReactNode } from 'react'

/**
 * Magnetic wrapper: as the pointer comes within `radius` px, the child leans toward it (up to `pull` of the distance, capped at `max` px)
 * and springs back when the pointer leaves. Pointer devices only; disabled for touch and for people who ask for reduced motion.
 * A single shared listener serves every magnet on the page.
 */
const magnets = new Set<HTMLElement>()
let bound = false
let frame = 0
let px = 0, py = 0, active = false

function paint() {
  frame = 0
  magnets.forEach((el) => {
    const r = el.getBoundingClientRect()
    const radius = Number(el.dataset.radius ?? 70), pull = Number(el.dataset.pull ?? 0.35), max = Number(el.dataset.max ?? 9)
    const cx = r.left + r.width / 2, cy = r.top + r.height / 2
    const dx = px - cx, dy = py - cy
    // distance from the pointer to the element's box (0 when inside), so wide pills attract along their whole length
    const ox = Math.max(r.left - px, 0, px - r.right), oy = Math.max(r.top - py, 0, py - r.bottom)
    const near = active && Math.hypot(ox, oy) < radius
    if (near) {
      const k = pull * (1 - Math.hypot(ox, oy) / radius * 0.5)
      const tx = Math.max(-max, Math.min(max, dx * k)), ty = Math.max(-max, Math.min(max, dy * k))
      el.style.transform = `translate3d(${tx.toFixed(1)}px, ${ty.toFixed(1)}px, 0) scale(1.04)`
      el.dataset.magnet = 'on'
    } else if (el.dataset.magnet === 'on') {
      el.style.transform = ''
      el.dataset.magnet = ''
    }
  })
}
function schedule() { if (!frame) frame = requestAnimationFrame(paint) }
function onMove(e: PointerEvent) { if (e.pointerType === 'touch') return; px = e.clientX; py = e.clientY; active = true; schedule() }
function onLeave() { active = false; schedule() }
function bind() {
  if (bound) return
  bound = true
  window.addEventListener('pointermove', onMove, { passive: true })
  document.addEventListener('pointerleave', onLeave)
  window.addEventListener('blur', onLeave)
}

export function Magnetic({ children, className = '', radius = 70, pull = 0.35, max = 9 }: { children: ReactNode; className?: string; radius?: number; pull?: number; max?: number }) {
  const ref = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    const el = ref.current
    if (!el || window.matchMedia('(prefers-reduced-motion: reduce)').matches || !window.matchMedia('(hover: hover)').matches) return
    magnets.add(el); bind()
    return () => { magnets.delete(el); el.style.transform = '' }
  }, [])
  return <span ref={ref} data-radius={radius} data-pull={pull} data-max={max} className={`magnet inline-flex ${className}`}>{children}</span>
}
