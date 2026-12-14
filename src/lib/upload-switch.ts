/**
 * Server-side switch for performance-track uploads. Uploads are PAUSED unless TRACK_UPLOADS_ENABLED is exactly the string "true".
 * Unset, empty, "TRUE", "1", "yes" and anything else mean paused. It is read at request time on the server and is deliberately
 * not a NEXT_PUBLIC_ variable, so it is never shipped to the browser.
 *
 * What it does NOT do: it does not block the database. register_track and finish_track are RPCs that a signed-in track manager can call
 * directly with their own session, whatever this switch says. Only the database migration M-065 (finish_track refuses anything the server
 * has not verified) closes that route. See docs/PERFORMANCE_V1_VERIFICATION.md.
 */
export function uploadsEnabled(env: Record<string, string | undefined> = process.env): boolean {
  return env.TRACK_UPLOADS_ENABLED === 'true'
}

export const UPLOADS_PAUSED_MESSAGE = 'Uploading tracks is paused right now. Tracks that are already saved still play as normal.'
