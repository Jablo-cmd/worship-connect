'use client'
import { useEffect } from 'react'
import { useRouter } from 'next/navigation'

/** Re-fetches the server-rendered page every few seconds while the tab is visible, so live lights stay current without a manual reload.
 *  (Polling, not Realtime: the head office reads other churches' summaries through functions, which Realtime cannot authorise.) */
export function AutoRefresh({ seconds = 30 }: { seconds?: number }) {
  const router = useRouter()
  useEffect(() => {
    const tick = () => { if (document.visibilityState === 'visible') router.refresh() }
    const id = setInterval(tick, seconds * 1000)
    const now = () => router.refresh()
    document.addEventListener('visibilitychange', tick)
    window.addEventListener('wc:refresh', now)   // a space says something changed (new announcement)
    return () => { clearInterval(id); document.removeEventListener('visibilitychange', tick); window.removeEventListener('wc:refresh', now) }
  }, [router, seconds])
  return null
}
