/**
 * Audio file validation for Performance tracks (Version 1: stereo MP3 and stereo WAV only).
 *
 * The same pure header checks run in the browser before upload and again on the server after upload, so the two always agree.
 * They read the real bytes (never the file name or the declared type). The browser additionally decodes the whole file
 * (see decodeCheck) to catch corruption that a header cannot show. No audio is ever transcoded or re-encoded.
 */
export const AUDIO_FORMATS = ['mp3', 'wav'] as const
export type AudioFormat = (typeof AUDIO_FORMATS)[number]
// Upload limit in MB. Default 50 = the database/bucket limit (M-064). Raise it only
// together with an approved migration that raises the same limit in the database.
function readConfiguredMb(): number {
  try {
    // Next inlines NEXT_PUBLIC_* at build time; plain bundles have no `process`.
    return Number(process.env.NEXT_PUBLIC_MAX_TRACK_MB)
  } catch {
    return NaN
  }
}
const configuredMb = readConfiguredMb()
export const MAX_AUDIO_MB = Number.isFinite(configuredMb) && configuredMb > 0 ? Math.min(configuredMb, 50) : 50
export const MAX_AUDIO_BYTES = MAX_AUDIO_MB * 1024 * 1024
/** How many leading bytes the header check needs. ID3 tags can be large (embedded artwork), so be generous. */
export const HEADER_BYTES = 1024 * 1024
export const MIME_FOR: Record<AudioFormat, string> = { mp3: 'audio/mpeg', wav: 'audio/wav' }
export const ACCEPT_ATTR = '.mp3,.wav,audio/mpeg,audio/wav,audio/x-wav'

export type AudioInfo = { format: AudioFormat; channels: number; sampleRate: number; bitsPerSample?: number }
export type Verdict = { ok: true; info: AudioInfo } | { ok: false; code: AudioErrorCode; message: string }
export type AudioErrorCode = 'empty' | 'too_large' | 'unsupported' | 'mono' | 'multichannel' | 'corrupt' | 'undecodable'

const MESSAGES: Record<AudioErrorCode, string> = {
  empty: 'The file is empty.',
  too_large: 'The file is larger than 50 MB.',
  unsupported: 'Only stereo MP3 and WAV files are supported.',
  mono: 'This audio is mono. Version 1 needs stereo (2-channel) audio. Export it as stereo and try again.',
  multichannel: 'This audio has more than two channels. Version 1 needs a stereo (2-channel) file.',
  corrupt: 'The file looks damaged or incomplete. Export it again and retry.',
  undecodable: 'This device could not decode the file. Export it again as a standard MP3 or WAV.',
}
const fail = (code: AudioErrorCode): Verdict => ({ ok: false, code, message: MESSAGES[code] })
export const audioMessage = (c: AudioErrorCode) => MESSAGES[c]

const ascii = (b: Uint8Array, o: number, n: number) => String.fromCharCode(...b.subarray(o, o + n))
const u32 = (b: Uint8Array, o: number) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0
const u16 = (b: Uint8Array, o: number) => b[o] | (b[o + 1] << 8)

// ---- WAV -------------------------------------------------------------------------------------------------------------
function checkWav(b: Uint8Array, fileSize: number): Verdict {
  if (b.length < 12 || ascii(b, 0, 4) !== 'RIFF' || ascii(b, 8, 4) !== 'WAVE') return fail('unsupported')
  let o = 12, fmt: { tag: number; ch: number; rate: number; bits: number } | null = null
  while (o + 8 <= b.length) {
    const id = ascii(b, o, 4), size = u32(b, o + 4)
    if (id === 'fmt ') {
      if (size < 16 || o + 8 + 16 > b.length) return fail('corrupt')
      let tag = u16(b, o + 8)
      if (tag === 0xfffe && size >= 40 && o + 8 + 26 <= b.length) tag = u16(b, o + 8 + 24) // WAVE_FORMAT_EXTENSIBLE sub-format
      fmt = { tag, ch: u16(b, o + 10), rate: u32(b, o + 12), bits: u16(b, o + 22) }
    } else if (id === 'data') {
      if (!fmt) return fail('corrupt')
      // The declared data length must fit the file (0 or 0xFFFFFFFF are used by streaming writers: tolerated).
      const end = o + 8 + size
      if (size !== 0 && size !== 0xffffffff && end > fileSize) return fail('corrupt')
      if (fmt.tag !== 1 && fmt.tag !== 3) return fail('unsupported') // PCM or float only; no ADPCM/mu-law/etc.
      if (fmt.ch < 1) return fail('corrupt')
      if (fmt.ch === 1) return fail('mono')
      if (fmt.ch > 2) return fail('multichannel')
      if (![8, 16, 24, 32].includes(fmt.bits) || fmt.rate < 8000 || fmt.rate > 192000) return fail('unsupported')
      return { ok: true, info: { format: 'wav', channels: 2, sampleRate: fmt.rate, bitsPerSample: fmt.bits } }
    }
    o += 8 + size + (size & 1)
    if (size > fileSize) return fail('corrupt')
  }
  return fail('corrupt')
}

// ---- MP3 -------------------------------------------------------------------------------------------------------------
const BITRATES: Record<string, number[]> = {
  v1l3: [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 0],
  v2l3: [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160, 0],
}
const RATES: Record<number, number[]> = { 3: [44100, 48000, 32000], 2: [22050, 24000, 16000], 0: [11025, 12000, 8000] }

type Frame = { len: number; channels: number; rate: number }
function frameAt(b: Uint8Array, i: number): Frame | null {
  if (i + 4 > b.length || b[i] !== 0xff || (b[i + 1] & 0xe0) !== 0xe0) return null
  const ver = (b[i + 1] >> 3) & 3, layer = (b[i + 1] >> 1) & 3, br = b[i + 2] >> 4, sr = (b[i + 2] >> 2) & 3, pad = (b[i + 2] >> 1) & 1, mode = b[i + 3] >> 6
  if (ver === 1 || layer !== 1 || br === 0 || br === 15 || sr === 3) return null // layer III only
  const bitrate = BITRATES[ver === 3 ? 'v1l3' : 'v2l3'][br] * 1000, rate = RATES[ver][sr]
  const len = Math.floor(((ver === 3 ? 144 : 72) * bitrate) / rate) + pad
  return len > 4 ? { len, channels: mode === 3 ? 1 : 2, rate } : null
}

function checkMp3(b: Uint8Array): Verdict {
  let start = 0
  if (b.length >= 10 && ascii(b, 0, 3) === 'ID3') start = 10 + (((b[6] & 0x7f) << 21) | ((b[7] & 0x7f) << 14) | ((b[8] & 0x7f) << 7) | (b[9] & 0x7f))
  // Find a frame header confirmed by a second valid frame exactly one frame later (rejects random 0xFF bytes).
  const limit = Math.min(b.length - 4, start + 64 * 1024)
  for (let i = start; i < limit; i++) {
    const f = frameAt(b, i); if (!f) continue
    const next = frameAt(b, i + f.len); if (!next || next.rate !== f.rate) continue
    if (f.channels === 1) return fail('mono')
    return { ok: true, info: { format: 'mp3', channels: 2, sampleRate: f.rate } }
  }
  return fail(start >= b.length ? 'corrupt' : 'unsupported')
}

/** Check the leading bytes of a file. `fileSize` is the whole file's size in bytes. */
export function validateAudioHeader(bytes: Uint8Array, fileSize: number): Verdict {
  if (!fileSize || fileSize <= 0) return fail('empty')
  if (fileSize > MAX_AUDIO_BYTES) return fail('too_large')
  if (bytes.length >= 12 && ascii(bytes, 0, 4) === 'RIFF') return checkWav(bytes, fileSize)
  if (bytes.length >= 4 && (ascii(bytes, 0, 3) === 'ID3' || (bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0))) return checkMp3(bytes)
  return fail('unsupported')
}

/** Browser: header check on the real bytes, then a full decode. Returns the duration (whole seconds) on success. */
export async function validateAudioFile(file: File): Promise<Verdict & { duration?: number }> {
  const head = new Uint8Array(await file.slice(0, HEADER_BYTES).arrayBuffer())
  const v = validateAudioHeader(head, file.size)
  if (!v.ok) return v
  const Ctx = (globalThis as unknown as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext }).AudioContext
    ?? (globalThis as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
  if (!Ctx) return { ...v, duration: undefined } // cannot decode here; the header check still passed
  const ctx = new Ctx()
  try {
    const buf = await ctx.decodeAudioData(await file.arrayBuffer())
    if (buf.numberOfChannels === 1) return fail('mono')
    if (buf.numberOfChannels !== 2 || !(buf.duration > 0)) return fail('undecodable')
    return { ...v, duration: Math.max(1, Math.round(buf.duration)) }
  } catch { return fail('undecodable') } finally { void ctx.close() }
}
