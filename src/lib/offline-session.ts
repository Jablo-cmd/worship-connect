import { OfflineStore } from '@/lib/offline-store'

/** Remove everything this browser kept for performance playback (audio copies and the cached live page). Call on sign-out. */
export async function purgeOfflineData() {
  try { await new OfflineStore().purgeAll() } catch { /* nothing stored, or storage unavailable */ }
  try { await caches.delete('wc-live-v1') } catch { /* no Cache API */ }
  try { (await navigator.serviceWorker?.getRegistration())?.active?.postMessage('purge') } catch { /* no service worker */ }
}
