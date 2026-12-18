// Helpers for the tests: read the ZIP / WAV / MIDI files FLIP exports, and find selectors in the source.
import fs from 'node:fs';
import path from 'node:path';

const buf = (x) => (Buffer.isBuffer(x) ? x : typeof x === 'string' ? fs.readFileSync(x) : Buffer.from(x));

// stored (uncompressed) zips, like FLIP writes
export function readZip(file) {
  const b = buf(file);
  const out = {};
  let o = 0;
  while (o + 30 <= b.length && b.readUInt32LE(o) === 0x04034b50) {
    const size = b.readUInt32LE(o + 18), nl = b.readUInt16LE(o + 26), xl = b.readUInt16LE(o + 28);
    const name = b.toString('utf8', o + 30, o + 30 + nl);
    const start = o + 30 + nl + xl;
    out[name] = b.subarray(start, start + size);
    o = start + size;
  }
  return out;
}

export function wavInfo(file) {
  const b = buf(file);
  const ok = b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WAVE';
  const ch = b.readUInt16LE(22), sr = b.readUInt32LE(24), bytes = b.readUInt32LE(40);
  const n = bytes / 2;
  let sum = 0, peak = 0, clip = 0, tail = 0;
  const tailFrom = n - Math.round(0.02 * sr) * ch;
  for (let i = 0; i < n; i++) {
    const v = b.readInt16LE(44 + i * 2) / 32768;
    sum += v * v;
    const a = Math.abs(v);
    if (a > peak) peak = a;
    if (a > 0.999) clip++;
    if (i >= tailFrom) tail += v * v;
  }
  return { ok, ch, sr, seconds: n / ch / sr, rms: Math.sqrt(sum / n), peak, clipped: clip / n, tailRms: Math.sqrt(tail / Math.max(1, n - tailFrom)) };
}

export function midiInfo(file) {
  const b = buf(file);
  const ok = b.toString('ascii', 0, 4) === 'MThd';
  const tracks = ok ? b.readUInt16BE(10) : 0;
  const notes = ok ? midiNotes(file).length : 0;
  return { ok, tracks, notes };
}

// every class used with the single-element $('.x') helper must exist exactly once in the panel
export function selectorsUsedOnce(root) {
  const files = [];
  const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).forEach((e) => {
    const p = path.join(d, e.name);
    if (e.isDirectory()) { if (!['node_modules', 'tests', 'dist', '.git', 'icons'].includes(e.name)) walk(p); }
    else if (/\.(js|ts)$/.test(e.name) && !/background|bridge|worklet/.test(e.name)) files.push(p);
  });
  walk(path.join(root, 'src'));
  const set = new Set();
  const re = /(?<![$\w])\$\(\s*'\.([\w-]+)'\s*\)/g;
  for (const f of files) { const s = fs.readFileSync(f, 'utf8'); let m; while ((m = re.exec(s))) set.add(m[1]); }
  return [...set].sort();
}

// note-ons in a MIDI file: { track, tick, ch, n, v }
export function midiNotes(file) {
  const b = buf(file);
  const notes = [];
  let o = 14, track = 0;
  while (o + 8 <= b.length && b.toString('ascii', o, o + 4) === 'MTrk') {
    const end = o + 8 + b.readUInt32BE(o + 4);
    let p = o + 8, tick = 0, run = 0;
    const vlq = () => { let v = 0, c; do { c = b[p++]; v = (v << 7) | (c & 0x7f); } while (c & 0x80); return v; };
    while (p < end) {
      tick += vlq();
      let st = b[p];
      if (st === 0xff) { p += 2; const l = vlq(); p += l; continue; }
      if (st & 0x80) p++; else st = run;
      run = st;
      const hi = st & 0xf0;
      if (hi === 0x90 || hi === 0x80) { const n = b[p], v = b[p + 1]; p += 2; if (hi === 0x90 && v > 0) notes.push({ track, tick, ch: st & 15, n, v }); }
      else if (hi === 0xc0 || hi === 0xd0) p += 1;
      else p += 2;
    }
    o = end; track++;
  }
  notes.ppq = b.readUInt16BE(12);
  return notes;
}
// time (s) of the first sound louder than `th`
export function firstOnset(file, th = 0.05) {
  const b = buf(file);
  const ch = b.readUInt16LE(22), sr = b.readUInt32LE(24), n = b.readUInt32LE(40) / 2;
  for (let i = 0; i < n; i++) if (Math.abs(b.readInt16LE(44 + i * 2) / 32768) > th) return Math.floor(i / ch) / sr;
  return -1;
}
