'use client'
const input = 'mt-1 block w-full rounded border border-slate-300 px-3 py-2 text-sm'

export type SongValues = { title?: string; subtitle?: string | null; original_artist?: string | null; default_key?: string | null; default_bpm?: number | null
  default_time_signature?: string | null; language?: string; ccli_song_number?: string | null; description?: string | null; status?: string }

/** Shared metadata fields for creating and editing a song. */
export function SongFields({ v = {}, showStatus = true }: { v?: SongValues; showStatus?: boolean }) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <label className="text-sm sm:col-span-2">Title<input name="title" required maxLength={200} defaultValue={v.title ?? ''} className={input} /></label>
      <label className="text-sm">Subtitle<input name="subtitle" maxLength={200} defaultValue={v.subtitle ?? ''} className={input} /></label>
      <label className="text-sm">Original artist<input name="original_artist" maxLength={200} defaultValue={v.original_artist ?? ''} className={input} /></label>
      <label className="text-sm">Default key<input name="default_key" placeholder="G, Bb, Am" maxLength={3} defaultValue={v.default_key ?? ''} className={input} /></label>
      <label className="text-sm">Tempo (BPM)<input name="default_bpm" type="number" min={20} max={400} defaultValue={v.default_bpm ?? ''} className={input} /></label>
      <label className="text-sm">Time signature<input name="default_time_signature" placeholder="4/4" maxLength={5} defaultValue={v.default_time_signature ?? ''} className={input} /></label>
      <label className="text-sm">Language<input name="language" maxLength={20} defaultValue={v.language ?? 'en'} className={input} /></label>
      <label className="text-sm">CCLI song number<input name="ccli_song_number" maxLength={30} defaultValue={v.ccli_song_number ?? ''} className={input} /></label>
      {showStatus && (
        <label className="text-sm">Status
          <select name="status" defaultValue={v.status === 'draft' ? 'draft' : 'active'} className={input}>
            <option value="active">Active</option><option value="draft">Draft</option>
          </select></label>
      )}
      <label className="text-sm sm:col-span-2">Notes about this song<textarea name="description" rows={2} maxLength={2000} defaultValue={v.description ?? ''} className={input} /></label>
    </div>
  )
}
