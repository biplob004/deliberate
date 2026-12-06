/**
 * Joining WAV audio. Ollama speaks in WAV (or raw PCM) only, and its streamed
 * WAV header leaves the sizes unset (0xFFFFFFFF), so pieces are parsed for
 * their format and samples, then written out as one WAV with correct sizes.
 */
export interface Pcm {
  sampleRate: number;
  channels: number;
  bitsPerSample: number;
  data: Uint8Array;
}

const tag = (v: DataView, at: number) => String.fromCharCode(v.getUint8(at), v.getUint8(at + 1), v.getUint8(at + 2), v.getUint8(at + 3));

export function parseWav(buf: ArrayBuffer): Pcm {
  const v = new DataView(buf);
  if (buf.byteLength < 12 || tag(v, 0) !== 'RIFF' || tag(v, 8) !== 'WAVE') throw new Error('Not a WAV file');
  let at = 12;
  let fmt: Omit<Pcm, 'data'> | null = null;
  while (at + 8 <= buf.byteLength) {
    const id = tag(v, at);
    const size = v.getUint32(at + 4, true);
    const body = at + 8;
    if (id === 'fmt ') {
      fmt = { channels: v.getUint16(body + 2, true), sampleRate: v.getUint32(body + 4, true), bitsPerSample: v.getUint16(body + 14, true) };
    } else if (id === 'data') {
      if (!fmt) throw new Error('WAV data before format');
      const end = size === 0xffffffff || body + size > buf.byteLength ? buf.byteLength : body + size; // streamed: unknown size
      return { ...fmt, data: new Uint8Array(buf, body, end - body) };
    }
    if (size === 0xffffffff) break;
    at = body + size + (size % 2);
  }
  throw new Error('WAV without audio data');
}

/** One WAV file from pieces that share a format. */
export function joinWav(pieces: Pcm[]): Uint8Array<ArrayBuffer> {
  if (!pieces.length) throw new Error('No audio');
  const { sampleRate, channels, bitsPerSample } = pieces[0]!;
  if (pieces.some((p) => p.sampleRate !== sampleRate || p.channels !== channels || p.bitsPerSample !== bitsPerSample)) {
    throw new Error('Audio pieces have different formats');
  }
  const dataLen = pieces.reduce((n, p) => n + p.data.length, 0);
  const out = new Uint8Array(44 + dataLen);
  const v = new DataView(out.buffer);
  const write = (at: number, s: string) => [...s].forEach((c, i) => v.setUint8(at + i, c.charCodeAt(0)));
  const blockAlign = (channels * bitsPerSample) / 8;
  write(0, 'RIFF');
  v.setUint32(4, 36 + dataLen, true);
  write(8, 'WAVE');
  write(12, 'fmt ');
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true); // PCM
  v.setUint16(22, channels, true);
  v.setUint32(24, sampleRate, true);
  v.setUint32(28, sampleRate * blockAlign, true);
  v.setUint16(32, blockAlign, true);
  v.setUint16(34, bitsPerSample, true);
  write(36, 'data');
  v.setUint32(40, dataLen, true);
  let at = 44;
  for (const p of pieces) {
    out.set(p.data, at);
    at += p.data.length;
  }
  return out;
}

/** Seconds of audio in a joined WAV. */
export function wavSeconds(p: Pcm): number {
  return p.data.length / (p.sampleRate * p.channels * (p.bitsPerSample / 8));
}
