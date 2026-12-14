import { describe, expect, it } from 'vitest'
import { validateAudioHeader, MAX_AUDIO_BYTES } from '@/lib/audio-validate'

function wav(ch: number, o: { tag?: number; bits?: number; rate?: number; dataLen?: number; declared?: number } = {}) {
  const bits = o.bits ?? 16, rate = o.rate ?? 44100, dataLen = o.dataLen ?? 4000
  const b = new Uint8Array(44 + dataLen), v = new DataView(b.buffer)
  b.set([...'RIFF'].map((c) => c.charCodeAt(0)), 0); v.setUint32(4, 36 + dataLen, true); b.set([...'WAVE'].map((c) => c.charCodeAt(0)), 8)
  b.set([...'fmt '].map((c) => c.charCodeAt(0)), 12); v.setUint32(16, 16, true); v.setUint16(20, o.tag ?? 1, true); v.setUint16(22, ch, true)
  v.setUint32(24, rate, true); v.setUint32(28, rate * ch * (bits / 8), true); v.setUint16(32, ch * (bits / 8), true); v.setUint16(34, bits, true)
  b.set([...'data'].map((c) => c.charCodeAt(0)), 36); v.setUint32(40, o.declared ?? dataLen, true)
  return b
}
/** n MPEG-1 Layer III frames at 128 kbps / 44.1 kHz (417-byte frames); mode 0 = stereo, 3 = mono. */
function mp3(mode: number, n = 4, id3 = 0) {
  const frame = new Uint8Array(417); frame.set([0xff, 0xfb, 0x90, (mode << 6) | 0x04])
  const b = new Uint8Array(id3 + frame.length * n)
  if (id3) { b.set([0x49, 0x44, 0x33, 4, 0, 0, 0, 0, (id3 - 10) >> 7 & 0x7f, (id3 - 10) & 0x7f]) }
  for (let i = 0; i < n; i++) b.set(frame, id3 + i * 417)
  return b
}

describe('stereo WAV', () => {
  it('accepts 16-bit and 24-bit stereo PCM, and float', () => {
    for (const o of [{}, { bits: 24 }, { tag: 3, bits: 32 }, { rate: 48000 }]) { const w = wav(2, o); expect(validateAudioHeader(w, w.length).ok).toBe(true) }
  })
  it('rejects mono and multichannel', () => {
    const m = wav(1); const r = validateAudioHeader(m, m.length); expect(r.ok === false && r.code).toBe('mono')
    const s = wav(6); const q = validateAudioHeader(s, s.length); expect(q.ok === false && q.code).toBe('multichannel')
  })
  it('rejects compressed WAV, truncated data and garbage', () => {
    const a = wav(2, { tag: 2 }); expect(validateAudioHeader(a, a.length).ok).toBe(false)
    const t = wav(2, { declared: 99999 }); const r = validateAudioHeader(t, t.length); expect(r.ok === false && r.code).toBe('corrupt')
    expect(validateAudioHeader(new Uint8Array(100).fill(7), 100).ok).toBe(false)
    expect(validateAudioHeader(wav(2).subarray(0, 30), 30).ok).toBe(false)
  })
})

describe('stereo MP3', () => {
  it('accepts stereo with and without an ID3 tag', () => {
    for (const b of [mp3(0), mp3(1), mp3(2), mp3(0, 4, 200)]) expect(validateAudioHeader(b, b.length).ok).toBe(true)
  })
  it('rejects mono', () => { const m = mp3(3); const r = validateAudioHeader(m, m.length); expect(r.ok === false && r.code).toBe('mono') })
  it('does not accept a lone sync pattern or a header with no second frame', () => {
    const b = new Uint8Array(2000); b.set([0xff, 0xfb, 0x90, 0x04], 10); expect(validateAudioHeader(b, b.length).ok).toBe(false)
    const one = mp3(0, 1); expect(validateAudioHeader(one, one.length).ok).toBe(false)
  })
})

describe('other content and limits', () => {
  it('rejects formats outside version 1 whatever the name says', () => {
    const ogg = new Uint8Array([0x4f, 0x67, 0x67, 0x53, 0, 2, 0, 0, 0, 0, 0, 0]); expect(validateAudioHeader(ogg, 5000).ok).toBe(false)
    const flac = new Uint8Array([0x66, 0x4c, 0x61, 0x43, 0, 0, 0, 0x22, 0, 0, 0, 0]); expect(validateAudioHeader(flac, 5000).ok).toBe(false)
    const m4a = new Uint8Array([0, 0, 0, 0x20, 0x66, 0x74, 0x79, 0x70, 0x4d, 0x34, 0x41, 0x20]); expect(validateAudioHeader(m4a, 5000).ok).toBe(false)
    const html = new TextEncoder().encode('<html><script>alert(1)</script></html>'); expect(validateAudioHeader(html, html.length).ok).toBe(false)
  })
  it('enforces size limits and empty files', () => {
    const w = wav(2); expect(validateAudioHeader(w, MAX_AUDIO_BYTES + 1)).toMatchObject({ ok: false, code: 'too_large' })
    expect(validateAudioHeader(new Uint8Array(0), 0)).toMatchObject({ ok: false, code: 'empty' })
  })
  it('every failure carries a plain-language message', () => {
    const r = validateAudioHeader(wav(1), 4044); expect(r.ok === false && r.message.length > 10).toBe(true)
  })
})
