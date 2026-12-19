// FLIP Sampler — multi-format audio export: WAV 16/24/32-bit float, AIFF 24-bit, FLAC lossless, OGG Opus.
// Everything runs locally in the browser with zero extra dependencies.
import DSP from './dsp';

export type ExportFormat = 'wav16' | 'wav24' | 'wav32' | 'aiff24' | 'flac' | 'ogg';

export interface FormatSpec {
  id: ExportFormat;
  label: string;
  ext: string;
  mime: string;
}

export const EXPORT_FORMATS: FormatSpec[] = [
  { id: 'wav16', label: 'WAV 16-BIT', ext: 'wav', mime: 'audio/wav' },
  { id: 'wav24', label: 'WAV 24-BIT', ext: 'wav', mime: 'audio/wav' },
  { id: 'wav32', label: 'WAV 32-BIT FLOAT', ext: 'wav', mime: 'audio/wav' },
  { id: 'aiff24', label: 'AIFF 24-BIT', ext: 'aiff', mime: 'audio/aiff' },
  { id: 'flac', label: 'FLAC LOSSLESS', ext: 'flac', mime: 'audio/flac' },
  { id: 'ogg', label: 'OGG OPUS', ext: 'ogg', mime: 'audio/ogg' },
];

export function formatInfo(fmt?: string): FormatSpec {
  return EXPORT_FORMATS.find((f) => f.id === fmt) || EXPORT_FORMATS[0];
}

const writeAscii = (v: DataView, o: number, s: string) => {
  for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i));
};

// ---- WAV 24-bit PCM (little-endian, TPDF dither) ----
function encodeWav24(channels: Float32Array[], sampleRate: number): Uint8Array<ArrayBuffer> {
  const nCh = channels.length;
  const len = channels[0].length;
  const dataBytes = len * nCh * 3;
  const buf = new ArrayBuffer(44 + dataBytes);
  const v = new DataView(buf);
  writeAscii(v, 0, 'RIFF'); v.setUint32(4, 36 + dataBytes, true); writeAscii(v, 8, 'WAVE');
  writeAscii(v, 12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, nCh, true);
  v.setUint32(24, sampleRate, true); v.setUint32(28, sampleRate * nCh * 3, true);
  v.setUint16(32, nCh * 3, true); v.setUint16(34, 24, true);
  writeAscii(v, 36, 'data'); v.setUint32(40, dataBytes, true);
  const bytes = new Uint8Array(buf);
  let o = 44;
  for (let i = 0; i < len; i++) {
    for (let c = 0; c < nCh; c++) {
      const dither = (Math.random() - Math.random()) / 8388608;
      const s = Math.max(-1, Math.min(1, channels[c][i] + dither));
      const iv = Math.max(-8388608, Math.min(8388607, Math.round(s < 0 ? s * 8388608 : s * 8388607)));
      bytes[o++] = iv & 0xff;
      bytes[o++] = (iv >> 8) & 0xff;
      bytes[o++] = (iv >> 16) & 0xff;
    }
  }
  return bytes;
}

// ---- WAV 32-bit IEEE float (little-endian) ----
function encodeWav32(channels: Float32Array[], sampleRate: number): Uint8Array<ArrayBuffer> {
  const nCh = channels.length;
  const len = channels[0].length;
  const dataBytes = len * nCh * 4;
  // RIFF (12) + fmt (26) + fact (12) + data (8 + dataBytes) = 58 + dataBytes
  const buf = new ArrayBuffer(58 + dataBytes);
  const v = new DataView(buf);
  writeAscii(v, 0, 'RIFF'); v.setUint32(4, 50 + dataBytes, true); writeAscii(v, 8, 'WAVE');
  writeAscii(v, 12, 'fmt '); v.setUint32(16, 18, true); v.setUint16(20, 3, true); v.setUint16(22, nCh, true);
  v.setUint32(24, sampleRate, true); v.setUint32(28, sampleRate * nCh * 4, true);
  v.setUint16(32, nCh * 4, true); v.setUint16(34, 32, true); v.setUint16(36, 0, true);
  writeAscii(v, 38, 'fact'); v.setUint32(42, 4, true); v.setUint32(46, len, true);
  writeAscii(v, 50, 'data'); v.setUint32(54, dataBytes, true);
  let o = 58;
  for (let i = 0; i < len; i++) {
    for (let c = 0; c < nCh; c++) {
      v.setFloat32(o, channels[c][i], true);
      o += 4;
    }
  }
  return new Uint8Array(buf);
}

// ---- AIFF 24-bit PCM (big-endian, 80-bit IEEE extended sample rate) ----
function writeExtended80(v: DataView, o: number, val: number) {
  let sign = 0;
  if (val < 0) { sign = 0x8000; val = -val; }
  if (val === 0) {
    v.setUint16(o, sign, false);
    v.setUint32(o + 2, 0, false);
    v.setUint32(o + 6, 0, false);
    return;
  }
  const exp = Math.floor(Math.log2(val));
  const f = val / Math.pow(2, exp); // [1, 2)
  const hi = Math.floor(f * 0x80000000);
  const lo = Math.round((f * 0x80000000 - hi) * 0x100000000);
  v.setUint16(o, sign | (exp + 16383), false);
  v.setUint32(o + 2, hi >>> 0, false);
  v.setUint32(o + 6, lo >>> 0, false);
}

function encodeAiff24(channels: Float32Array[], sampleRate: number): Uint8Array<ArrayBuffer> {
  const nCh = channels.length;
  const len = channels[0].length;
  const pcmBytes = len * nCh * 3;
  const pad = pcmBytes & 1;
  const ssndSize = 8 + pcmBytes;
  // FORM (12) + COMM (26) + SSND (8 + ssndSize + pad)
  const total = 12 + 26 + 8 + ssndSize + pad;
  const buf = new ArrayBuffer(total);
  const v = new DataView(buf);
  writeAscii(v, 0, 'FORM'); v.setUint32(4, total - 8, false); writeAscii(v, 8, 'AIFF');
  writeAscii(v, 12, 'COMM'); v.setUint32(16, 18, false);
  v.setUint16(20, nCh, false); v.setUint32(22, len, false); v.setUint16(26, 24, false);
  writeExtended80(v, 28, sampleRate);
  writeAscii(v, 38, 'SSND'); v.setUint32(42, ssndSize, false);
  v.setUint32(46, 0, false); v.setUint32(50, 0, false);
  const bytes = new Uint8Array(buf);
  let o = 54;
  for (let i = 0; i < len; i++) {
    for (let c = 0; c < nCh; c++) {
      const dither = (Math.random() - Math.random()) / 8388608;
      const s = Math.max(-1, Math.min(1, channels[c][i] + dither));
      const iv = Math.max(-8388608, Math.min(8388607, Math.round(s < 0 ? s * 8388608 : s * 8388607)));
      bytes[o++] = (iv >> 16) & 0xff;
      bytes[o++] = (iv >> 8) & 0xff;
      bytes[o++] = iv & 0xff;
    }
  }
  return bytes;
}

// ---- FLAC 16-bit lossless (RFC 9639: CONSTANT, FIXED 0..4 with Golomb-Rice, VERBATIM fallback) ----
const flacCrc8Table = (() => {
  const t = new Uint8Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let b = 0; b < 8; b++) c = (c & 0x80) ? ((c << 1) ^ 0x07) & 0xff : (c << 1) & 0xff;
    t[i] = c;
  }
  return t;
})();
const flacCrc16Table = (() => {
  const t = new Uint16Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i << 8;
    for (let b = 0; b < 8; b++) c = (c & 0x8000) ? ((c << 1) ^ 0x8005) & 0xffff : (c << 1) & 0xffff;
    t[i] = c;
  }
  return t;
})();
function crc8(bytes: Uint8Array, start: number, end: number): number {
  let c = 0;
  for (let i = start; i < end; i++) c = flacCrc8Table[c ^ bytes[i]];
  return c;
}
function crc16(bytes: Uint8Array, start: number, end: number): number {
  let c = 0;
  for (let i = start; i < end; i++) c = ((c << 8) ^ flacCrc16Table[((c >> 8) ^ bytes[i]) & 0xff]) & 0xffff;
  return c;
}

class BitWriter {
  buf: Uint8Array;
  pos = 0;
  cur = 0;
  bits = 0;
  constructor(initial = 4096) { this.buf = new Uint8Array(initial); }
  private grow(extra: number) {
    if (this.pos + extra <= this.buf.length) return;
    let nextLen = this.buf.length;
    while (nextLen < this.pos + extra) nextLen *= 2;
    const next = new Uint8Array(nextLen);
    next.set(this.buf);
    this.buf = next;
  }
  writeBits(val: number, n: number) {
    if (n <= 0) return;
    if (n > 24) {
      const hi = n - 24;
      this.writeBits(Math.floor(val / 16777216), hi);
      this.writeBits(val & 0xffffff, 24);
      return;
    }
    this.grow(8);
    this.cur = (this.cur * (1 << n)) + (val >>> 0) % (1 << n);
    this.bits += n;
    while (this.bits >= 8) {
      this.bits -= 8;
      this.buf[this.pos++] = Math.floor(this.cur / (1 << this.bits)) & 0xff;
      this.cur %= 1 << this.bits;
    }
  }
  writeUnary(q: number) {
    if (q >= 32) {
      this.grow(Math.ceil((q + 1) / 8) + 8);
      while (q >= 24) { this.writeBits(0, 24); q -= 24; }
    }
    this.writeBits(1, q + 1);
  }
  writeByte(b: number) {
    if (this.bits === 0) {
      this.grow(1);
      this.buf[this.pos++] = b & 0xff;
    } else {
      this.writeBits(b, 8);
    }
  }
  padToByte() {
    if (this.bits > 0) this.writeBits(0, 8 - this.bits);
  }
  writeUtf8(n: number) {
    if (n < 0x80) { this.writeByte(n); return; }
    const tmp: number[] = [];
    let bits = n < 0x800 ? 11 : n < 0x10000 ? 16 : n < 0x200000 ? 21 : n < 0x4000000 ? 26 : 31;
    const bytes = Math.ceil((bits + 1) / 6);
    for (let i = 0; i < bytes - 1; i++) {
      tmp.push(0x80 | (n & 0x3f));
      n = Math.floor(n / 64);
    }
    const leadMask = ((0xff << (8 - bytes)) & 0xff);
    this.writeByte(leadMask | n);
    for (let i = tmp.length - 1; i >= 0; i--) this.writeByte(tmp[i]);
  }
  finish(): Uint8Array {
    this.padToByte();
    return this.buf.subarray(0, this.pos);
  }
}

function flacSampleRateCode(sr: number): [number, number] {
  if (sr === 88200) return [0x01, 0];
  if (sr === 176400) return [0x02, 0];
  if (sr === 192000) return [0x03, 0];
  if (sr === 8000) return [0x04, 0];
  if (sr === 16000) return [0x05, 0];
  if (sr === 22050) return [0x06, 0];
  if (sr === 24000) return [0x07, 0];
  if (sr === 32000) return [0x08, 0];
  if (sr === 44100) return [0x09, 0];
  if (sr === 48000) return [0x0a, 0];
  if (sr === 96000) return [0x0b, 0];
  if (sr % 1000 === 0 && sr <= 255000) return [0x0c, sr / 1000];
  if (sr <= 65535) return [0x0d, sr];
  if (sr % 10 === 0 && sr <= 655350) return [0x0e, sr / 10];
  return [0x00, 0];
}

function encodeFlac(channels: Float32Array[], sampleRate: number): Uint8Array<ArrayBuffer> {
  const nCh = Math.min(8, channels.length);
  const totalSamples = channels[0].length;
  const BLOCK = 4096;
  const bw = new BitWriter(Math.max(4096, Math.floor(totalSamples * nCh * 1.4)));

  // Stream marker "fLaC"
  bw.writeByte(0x66); bw.writeByte(0x4c); bw.writeByte(0x61); bw.writeByte(0x43);
  // METADATA_BLOCK_HEADER: last-metadata-block=1, type=0 (STREAMINFO), length=34
  bw.writeByte(0x80); bw.writeBits(34, 24);
  // STREAMINFO
  bw.writeBits(16, 16); // min block size
  bw.writeBits(BLOCK, 16); // max block size
  bw.writeBits(0, 24); // min frame size (unknown)
  bw.writeBits(0, 24); // max frame size (unknown)
  bw.writeBits(sampleRate, 20);
  bw.writeBits(nCh - 1, 3);
  bw.writeBits(16 - 1, 5); // 16-bit
  bw.writeBits(Math.floor(totalSamples / 4294967296), 4);
  bw.writeBits(totalSamples >>> 0, 32);
  for (let i = 0; i < 16; i++) bw.writeByte(0); // MD5 omitted

  const pcm = new Int32Array(BLOCK);
  const resBuf = new Int32Array(BLOCK);
  const [srCode, srExtra] = flacSampleRateCode(sampleRate);
  const frameCount = Math.ceil(totalSamples / BLOCK);

  for (let frameIdx = 0; frameIdx < frameCount; frameIdx++) {
    const start = frameIdx * BLOCK;
    const bs = Math.min(BLOCK, totalSamples - start);
    const frameStartByte = bw.pos;

    // Frame header
    bw.writeBits(0x3ffe, 14); // sync code
    bw.writeBits(0, 1); // reserved
    bw.writeBits(0, 1); // fixed blocksize strategy
    const bsCode = bs === 4096 ? 0x0c : 0x07;
    bw.writeBits(bsCode, 4);
    bw.writeBits(srCode, 4);
    bw.writeBits(nCh - 1, 4); // independent channels
    bw.writeBits(0x04, 3); // 16-bit per sample
    bw.writeBits(0, 1); // reserved
    bw.writeUtf8(frameIdx);
    if (bsCode === 0x07) bw.writeBits(bs - 1, 16);
    if (srCode === 0x0c) bw.writeByte(srExtra);
    else if (srCode === 0x0d || srCode === 0x0e) bw.writeBits(srExtra, 16);
    const hdrCrc = crc8(bw.buf, frameStartByte, bw.pos);
    bw.writeByte(hdrCrc);

    // Subframes
    for (let c = 0; c < nCh; c++) {
      const src = channels[c];
      let first = 0, same = true;
      for (let i = 0; i < bs; i++) {
        const dither = (Math.random() - Math.random()) / 32768;
        const s = Math.max(-1, Math.min(1, src[start + i] + dither));
        const iv = Math.max(-32768, Math.min(32767, Math.round(s < 0 ? s * 32768 : s * 32767)));
        pcm[i] = iv;
        if (i === 0) first = iv;
        else if (iv !== first) same = false;
      }
      if (same) {
        // CONSTANT subframe
        bw.writeBits(0x00, 8);
        bw.writeBits(first & 0xffff, 16);
        continue;
      }
      // Try FIXED predictors 0..4 and pick lowest bit cost vs VERBATIM
      const verbatimBits = 8 + bs * 16;
      let bestBits = verbatimBits;
      let bestOrder = -1;
      let bestParam = 0;

      const maxOrder = Math.min(4, bs);
      for (let order = 0; order <= maxOrder; order++) {
        const rc = bs - order;
        if (rc <= 0) continue;
        let absSum = 0;
        if (order === 0) {
          for (let i = 0; i < rc; i++) { const r = pcm[i]; resBuf[i] = r; absSum += r < 0 ? -r : r; }
        } else if (order === 1) {
          for (let i = 0; i < rc; i++) { const r = pcm[i + 1] - pcm[i]; resBuf[i] = r; absSum += r < 0 ? -r : r; }
        } else if (order === 2) {
          for (let i = 0; i < rc; i++) { const r = pcm[i + 2] - 2 * pcm[i + 1] + pcm[i]; resBuf[i] = r; absSum += r < 0 ? -r : r; }
        } else if (order === 3) {
          for (let i = 0; i < rc; i++) { const r = pcm[i + 3] - 3 * pcm[i + 2] + 3 * pcm[i + 1] - pcm[i]; resBuf[i] = r; absSum += r < 0 ? -r : r; }
        } else {
          for (let i = 0; i < rc; i++) { const r = pcm[i + 4] - 4 * pcm[i + 3] + 6 * pcm[i + 2] - 4 * pcm[i + 1] + pcm[i]; resBuf[i] = r; absSum += r < 0 ? -r : r; }
        }
        // Estimate best Rice parameter p (0..14)
        const mean = absSum / rc;
        let p0 = mean <= 1 ? 0 : Math.min(14, Math.max(0, Math.floor(Math.log2(mean * Math.LN2))));
        const lo = Math.max(0, p0 - 1), hi = Math.min(14, p0 + 1);
        for (let p = lo; p <= hi; p++) {
          let maxQ = 0;
          let rBits = 8 + order * 16 + 2 + 4 + 4; // subframe hdr + warmup + coding method + partition order + rice param
          for (let i = 0; i < rc; i++) {
            const rv = resBuf[i];
            const z = rv >= 0 ? rv * 2 : -rv * 2 - 1;
            const q = z >>> p;
            if (q > maxQ) maxQ = q;
            rBits += q + 1 + p;
          }
          if (maxQ <= 4096 && rBits < bestBits) {
            bestBits = rBits;
            bestOrder = order;
            bestParam = p;
          }
        }
      }

      if (bestOrder < 0) {
        // VERBATIM subframe
        bw.writeBits(0x02, 8);
        for (let i = 0; i < bs; i++) bw.writeBits(pcm[i] & 0xffff, 16);
      } else {
        // FIXED subframe (type 0b001000 | order, shifted left 1 bit, wasted=0)
        bw.writeBits((0x08 | bestOrder) << 1, 8);
        for (let i = 0; i < bestOrder; i++) bw.writeBits(pcm[i] & 0xffff, 16);
        bw.writeBits(0, 2); // 4-bit Rice parameter residual coding method
        bw.writeBits(0, 4); // partition order = 0 (single partition)
        bw.writeBits(bestParam, 4);
        const rc = bs - bestOrder;
        const p = bestParam;
        const mask = (1 << p) - 1;
        for (let i = 0; i < rc; i++) {
          let rv: number;
          if (bestOrder === 0) rv = pcm[i];
          else if (bestOrder === 1) rv = pcm[i + 1] - pcm[i];
          else if (bestOrder === 2) rv = pcm[i + 2] - 2 * pcm[i + 1] + pcm[i];
          else if (bestOrder === 3) rv = pcm[i + 3] - 3 * pcm[i + 2] + 3 * pcm[i + 1] - pcm[i];
          else rv = pcm[i + 4] - 4 * pcm[i + 3] + 6 * pcm[i + 2] - 4 * pcm[i + 1] + pcm[i];
          const z = rv >= 0 ? rv * 2 : -rv * 2 - 1;
          bw.writeUnary(z >>> p);
          if (p > 0) bw.writeBits(z & mask, p);
        }
      }
    }
    bw.padToByte();
    const fCrc = crc16(bw.buf, frameStartByte, bw.pos);
    bw.writeBits(fCrc, 16);
  }
  return bw.finish().slice();
}

// ---- OGG Opus (RFC 7845) via WebCodecs AudioEncoder ----
const oggCrcTable = (() => {
  const t = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let r = i << 24;
    for (let j = 0; j < 8; j++) r = (r & 0x80000000) ? ((r << 1) ^ 0x04c11db7) : (r << 1);
    t[i] = r >>> 0;
  }
  return t;
})();
function oggCrc(page: Uint8Array): number {
  let c = 0;
  for (let i = 0; i < page.length; i++) c = ((c << 8) ^ oggCrcTable[((c >>> 24) ^ page[i]) & 0xff]) >>> 0;
  return c >>> 0;
}
function buildOggPage(packets: Uint8Array[], headerType: number, granule: number, serial: number, seq: number): Uint8Array {
  const segs: number[] = [];
  let bodyLen = 0;
  for (const p of packets) {
    let rem = p.length;
    while (rem >= 255) { segs.push(255); rem -= 255; }
    segs.push(rem);
    bodyLen += p.length;
  }
  const page = new Uint8Array(27 + segs.length + bodyLen);
  const v = new DataView(page.buffer);
  writeAscii(v, 0, 'OggS');
  page[4] = 0; // version
  page[5] = headerType;
  const gLo = granule >>> 0;
  const gHi = Math.floor(granule / 4294967296) >>> 0;
  v.setUint32(6, gLo, true);
  v.setUint32(10, gHi, true);
  v.setUint32(14, serial >>> 0, true);
  v.setUint32(18, seq >>> 0, true);
  v.setUint32(22, 0, true); // CRC placeholder
  page[26] = segs.length;
  page.set(segs, 27);
  let o = 27 + segs.length;
  for (const p of packets) { page.set(p, o); o += p.length; }
  v.setUint32(22, oggCrc(page), true);
  return page;
}

function concatBytes(parts: Uint8Array[]): Uint8Array<ArrayBuffer> {
  let total = 0;
  for (const p of parts) total += p.length;
  const out = new Uint8Array(total);
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}

async function encodeOggOpus(channels: Float32Array[], sampleRate: number): Promise<Uint8Array<ArrayBuffer>> {
  if (typeof AudioEncoder === 'undefined' || typeof AudioData === 'undefined') {
    throw new Error('OGG Opus export needs a browser with WebCodecs AudioEncoder.');
  }
  const SR = 48000;
  const src = sampleRate === SR ? channels : DSP.resample(channels, sampleRate / SR);
  const nCh = Math.min(2, src.length);
  const totalSamples = src[0].length;
  const chunks: Uint8Array[] = [];
  let opusHead: Uint8Array | null = null;
  let encErr: Error | null = null;

  const encoder = new AudioEncoder({
    output(chunk, meta) {
      if (!opusHead && meta?.decoderConfig?.description) {
        const desc = meta.decoderConfig.description;
        const raw = desc instanceof ArrayBuffer ? new Uint8Array(desc) : new Uint8Array((desc as ArrayBufferView).buffer, (desc as ArrayBufferView).byteOffset, (desc as ArrayBufferView).byteLength);
        if (raw.length >= 19 && raw[0] === 0x4f && raw[1] === 0x70 && raw[2] === 0x75 && raw[3] === 0x73 && raw[4] === 0x48 && raw[5] === 0x65 && raw[6] === 0x61 && raw[7] === 0x64) {
          opusHead = raw.slice();
        }
      }
      const b = new Uint8Array(chunk.byteLength);
      chunk.copyTo(b);
      chunks.push(b);
    },
    error(e) { encErr = e; },
  });

  try {
    encoder.configure({ codec: 'opus', sampleRate: SR, numberOfChannels: nCh, bitrate: 192000 });
    const FRAME = 960; // 20 ms at 48 kHz
    const planar = new Float32Array(FRAME * nCh);
    for (let off = 0; off < totalSamples; off += FRAME) {
      if (encErr) throw encErr;
      const count = Math.min(FRAME, totalSamples - off);
      const buf = count === FRAME ? planar : new Float32Array(count * nCh);
      for (let c = 0; c < nCh; c++) buf.set(src[c].subarray(off, off + count), c * count);
      const ad = new AudioData({
        format: 'f32-planar',
        sampleRate: SR,
        numberOfFrames: count,
        numberOfChannels: nCh,
        timestamp: Math.round((off / SR) * 1e6),
        data: buf,
      });
      try { encoder.encode(ad); } finally { ad.close(); }
    }
    await encoder.flush();
    if (encErr) throw encErr;
  } finally {
    if (encoder.state !== 'closed') encoder.close();
  }

  let preSkip = 312;
  if (opusHead) {
    const hv = new DataView(opusHead.buffer, opusHead.byteOffset, opusHead.byteLength);
    preSkip = hv.getUint16(10, true);
  } else {
    opusHead = new Uint8Array(19);
    const hv = new DataView(opusHead.buffer);
    writeAscii(hv, 0, 'OpusHead');
    opusHead[8] = 1; // version
    opusHead[9] = nCh;
    hv.setUint16(10, preSkip, true);
    hv.setUint32(12, sampleRate, true);
    hv.setInt16(16, 0, true); // output gain
    opusHead[18] = 0; // channel mapping family 0
  }
  const opusTags = new Uint8Array(8 + 4 + 4 + 4);
  const tv = new DataView(opusTags.buffer);
  writeAscii(tv, 0, 'OpusTags');
  tv.setUint32(8, 4, true);
  writeAscii(tv, 12, 'FLIP');
  tv.setUint32(16, 0, true);

  const serial = 0x464c4950; // "FLIP"
  const pages: Uint8Array[] = [];
  let seq = 0;
  pages.push(buildOggPage([opusHead], 0x02, 0, serial, seq++)); // BOS
  pages.push(buildOggPage([opusTags], 0x00, 0, serial, seq++));

  // Group audio packets into pages (up to ~40 packets per page, staying well under 255 lacing segments)
  const MAX_PKTS = 40;
  let granule = 0;
  for (let i = 0; i < chunks.length; ) {
    const batch: Uint8Array[] = [];
    let segCount = 0;
    while (i < chunks.length && batch.length < MAX_PKTS) {
      const need = Math.floor(chunks[i].length / 255) + 1;
      if (segCount + need > 250 && batch.length > 0) break;
      batch.push(chunks[i++]);
      segCount += need;
    }
    const isLast = i >= chunks.length;
    granule = isLast ? totalSamples + preSkip : Math.min(totalSamples + preSkip, granule + batch.length * 960);
    pages.push(buildOggPage(batch, isLast ? 0x04 : 0x00, granule, serial, seq++));
  }
  if (!chunks.length) {
    pages.push(buildOggPage([new Uint8Array([0xf8, 0xff, 0xfe])], 0x04, preSkip, serial, seq++));
  }
  return concatBytes(pages);
}

export async function encodeAudio(
  channels: Float32Array[],
  sampleRate: number,
  fmt: ExportFormat = 'wav16',
): Promise<{ data: Uint8Array<ArrayBuffer>; ext: string; mime: string }> {
  const info = formatInfo(fmt);
  let data: Uint8Array<ArrayBuffer>;
  if (info.id === 'wav24') data = encodeWav24(channels, sampleRate);
  else if (info.id === 'wav32') data = encodeWav32(channels, sampleRate);
  else if (info.id === 'aiff24') data = encodeAiff24(channels, sampleRate);
  else if (info.id === 'flac') data = encodeFlac(channels, sampleRate);
  else if (info.id === 'ogg') data = await encodeOggOpus(channels, sampleRate);
  else data = DSP.encodeWav(channels, sampleRate) as Uint8Array<ArrayBuffer>;
  return { data, ext: info.ext, mime: info.mime };
}

const CrateFormats = { EXPORT_FORMATS, formatInfo, encodeAudio };
export default CrateFormats;
