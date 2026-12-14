/**
 * Persistent offline copies of performance tracks (IndexedDB).
 *
 *  - A copy is written only after the whole file was received AND its byte count matched the size the database recorded AND its
 *    header passed the same audio check used at upload. It is written in one transaction, so an interrupted download leaves nothing
 *    behind and is simply reported as "not downloaded".
 *  - Every key is  user : organisation : track. Reads must name all three, so another account or organisation on the same browser
 *    can never see a copy. purgeExcept() is run on entering the performance pages and purgeAll() on sign-out.
 *  - Storage is the browser's, not ours: it can be evicted under pressure unless persistent storage was granted. Status is therefore
 *    always re-verified from what is really stored, never remembered.
 */
import { validateAudioHeader, HEADER_BYTES } from '@/lib/audio-validate'

const DB = 'wc-offline-tracks', STORE = 'tracks'
export type OfflineScope = { userId: string; orgId: string }
export type TrackRef = { id: string; storage_path: string; size_bytes: number; mime_type: string }
export type OfflineStatus = 'ready' | 'missing' | 'incomplete'
type Row = { key: string; userId: string; orgId: string; trackId: string; path: string; size: number; mime: string; savedAt: number; blob: Blob }

const keyOf = (s: OfflineScope, trackId: string) => `${s.userId}:${s.orgId}:${trackId}`
const wrap = <T,>(r: IDBRequest<T>) => new Promise<T>((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error) })
const done = (t: IDBTransaction) => new Promise<void>((res, rej) => { t.oncomplete = () => res(); t.onerror = () => rej(t.error); t.onabort = () => rej(t.error) })

export const offlineSupported = (idb: IDBFactory | undefined = globalThis.indexedDB) => !!idb

export class OfflineStore {
  private dbp: Promise<IDBDatabase> | null = null
  constructor(private readonly idb: IDBFactory = indexedDB, private readonly name = DB) {}

  private db() {
    this.dbp ??= new Promise<IDBDatabase>((res, rej) => {
      const r = this.idb.open(this.name, 1)
      r.onupgradeneeded = () => { r.result.createObjectStore(STORE, { keyPath: 'key' }).createIndex('userId', 'userId') }
      r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error)
    })
    return this.dbp
  }
  private async tx(mode: IDBTransactionMode) { const t = (await this.db()).transaction(STORE, mode); return { t, s: t.objectStore(STORE) } }

  /** Re-verifies what is really stored: a record only counts when the blob is intact and matches the database's size and path. */
  async status(scope: OfflineScope, tracks: TrackRef[]): Promise<Record<string, OfflineStatus>> {
    const { s } = await this.tx('readonly'); const out: Record<string, OfflineStatus> = {}
    for (const t of tracks) {
      const row = (await wrap(s.get(keyOf(scope, t.id)))) as Row | undefined
      out[t.id] = !row ? 'missing' : row.size === t.size_bytes && row.blob.size === t.size_bytes && row.path === t.storage_path && row.userId === scope.userId && row.orgId === scope.orgId ? 'ready' : 'incomplete'
    }
    return out
  }

  async getBlob(scope: OfflineScope, track: TrackRef): Promise<Blob | null> {
    const { s } = await this.tx('readonly'); const row = (await wrap(s.get(keyOf(scope, track.id)))) as Row | undefined
    return row && row.blob.size === track.size_bytes && row.path === track.storage_path ? row.blob : null
  }

  /** Download, verify, then store. Throws on any shortfall; nothing is stored in that case. */
  async download(scope: OfflineScope, track: TrackRef, url: string, onProgress?: (fraction: number) => void, signal?: AbortSignal): Promise<void> {
    const resp = await fetch(url, { signal })
    if (!resp.ok || !resp.body) throw new Error('download_failed')
    const reader = resp.body.getReader(); const chunks: Uint8Array<ArrayBuffer>[] = []; let got = 0
    for (;;) {
      const { done: end, value } = await reader.read(); if (end) break
      chunks.push(value as Uint8Array<ArrayBuffer>); got += value.length; onProgress?.(Math.min(1, got / track.size_bytes))
      if (got > track.size_bytes) throw new Error('size_mismatch')
    }
    if (got !== track.size_bytes) throw new Error('size_mismatch')
    const blob = new Blob(chunks, { type: track.mime_type })
    const head = new Uint8Array(await blob.slice(0, HEADER_BYTES).arrayBuffer())
    if (!validateAudioHeader(head, blob.size).ok) throw new Error('not_audio')
    const { t, s } = await this.tx('readwrite')
    s.put({ key: keyOf(scope, track.id), userId: scope.userId, orgId: scope.orgId, trackId: track.id, path: track.storage_path, size: got, mime: track.mime_type, savedAt: Date.now(), blob } satisfies Row)
    await done(t); onProgress?.(1)
  }

  async remove(scope: OfflineScope, trackId: string) { const { t, s } = await this.tx('readwrite'); s.delete(keyOf(scope, trackId)); await done(t) }
  async clearOrg(scope: OfflineScope) {
    const { t, s } = await this.tx('readwrite'); const all = (await wrap(s.getAll())) as Row[]
    for (const r of all) if (r.userId === scope.userId && r.orgId === scope.orgId) s.delete(r.key)
    await done(t)
  }
  /** Delete every copy that does not belong to this user (account switch on a shared device). */
  async purgeExcept(userId: string) {
    const { t, s } = await this.tx('readwrite'); const all = (await wrap(s.getAll())) as Row[]
    for (const r of all) if (r.userId !== userId) s.delete(r.key)
    await done(t)
  }
  async purgeAll() { const { t, s } = await this.tx('readwrite'); s.clear(); await done(t) }
}

export async function storageEstimate(): Promise<{ free: number | null; persisted: boolean }> {
  try {
    const e = await navigator.storage?.estimate?.()
    const persisted = (await navigator.storage?.persisted?.()) ?? false
    return { free: e?.quota != null && e.usage != null ? e.quota - e.usage : null, persisted }
  } catch { return { free: null, persisted: false } }
}
export const requestPersistence = async () => { try { return (await navigator.storage?.persist?.()) ?? false } catch { return false } }
