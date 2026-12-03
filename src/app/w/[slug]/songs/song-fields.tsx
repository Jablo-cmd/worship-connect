'use client'
const input = 'mt-1 block w-full rounded border border-slate-300 px-3 py-2 text-sm'

export type SongValues = { title?: string; subtitle?: string | null; original_artist?: string | null; default_key?: string | null; default_bpm?: number | null
  default_time_signature?: string | null; language?: string; ccli_song_number?: string | null; description?: string | null; status?: string }

/** Shared metadata fields for creating and editing a song. */
export function SongFields({ v = {}, showStatus = true }: { v?: SongValues; showStatus?: boolean }) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <label className="text-sm sm:col-span-2">Song title<input name="title" required maxLength={200} defaultValue={v.title ?? ''} className={input} /></label>
      <label className="text-sm">Other name (optional)<input name="subtitle" maxLength={200} defaultValue={v.subtitle ?? ''} className={input} /></label>
      <label className="text-sm">Who wrote or sings it?<input name="original_artist" maxLength={200} defaultValue={v.original_artist ?? ''} className={input} /></label>
      <label className="text-sm">Key we sing it in<input name="default_key" required placeholder="G, Bb, Am" maxLength={3} defaultValue={v.default_key ?? ''} className={input} /></label>
      <label className="text-sm">Speed (beats per minute)<input name="default_bpm" type="number" min={20} max={400} defaultValue={v.default_bpm ?? ''} className={input} /></label>
      <label className="text-sm">Beat pattern, for example 4/4<input name="default_time_signature" required placeholder="4/4" maxLength={5} defaultValue={v.default_time_signature ?? ''} className={input} /></label>
      <label className="text-sm">Language<input name="language" maxLength={20} defaultValue={v.language ?? 'en'} className={input} /></label>
      <label className="text-sm">CCLI number (only if you have one)<input name="ccli_song_number" maxLength={30} defaultValue={v.ccli_song_number ?? ''} className={input} /></label>
      {showStatus && (
        <label className="text-sm">Is it ready to use?
          <select name="status" defaultValue={v.status === 'draft' ? 'draft' : 'active'} className={input}>
            <option value="active">Yes, ready to use</option><option value="draft">Not yet, still unfinished</option>
          </select></label>
      )}
      <label className="text-sm sm:col-span-2">Anything to remember about this song<textarea name="description" rows={2} maxLength={2000} defaultValue={v.description ?? ''} className={input} /></label>
    </div>
  )
}
