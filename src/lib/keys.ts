// FLIP Sampler — "Keys": hears the key, tuning and chords of your sample, then writes chords,
// a melody and a bassline in that key (neo soul / boom bap / Dilla / house flavours),
// plays them with built-in synths and exports MIDI.
import DSP from './dsp';

const NOTE = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
const Q = {
  maj: { iv: [0, 4, 7], s: '' }, min: { iv: [0, 3, 7], s: 'm' },
  dom7: { iv: [0, 4, 7, 10], s: '7' }, maj7: { iv: [0, 4, 7, 11], s: 'maj7' }, min7: { iv: [0, 3, 7, 10], s: 'm7' },
  maj9: { iv: [0, 4, 7, 11, 14], s: 'maj9' }, min9: { iv: [0, 3, 7, 10, 14], s: 'm9' }, dom9: { iv: [0, 4, 7, 10, 14], s: '9' },
  min11: { iv: [0, 3, 7, 10, 14, 17], s: 'm11' }, sus9: { iv: [0, 5, 7, 10, 14], s: '9sus' },
  dom13: { iv: [0, 4, 10, 14, 21], s: '13' }, add9: { iv: [0, 4, 7, 14], s: 'add9' }, six9: { iv: [0, 4, 7, 9, 14], s: '6/9' },
};
const chordName = (root, q) => NOTE[((root % 12) + 12) % 12] + Q[q].s;
const SCALE = { major: [0, 2, 4, 5, 7, 9, 11], minor: [0, 2, 3, 5, 7, 8, 10] };
const PENT = { major: [0, 2, 4, 7, 9], minor: [0, 3, 5, 7, 10] };

const rngFrom = (seed) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const pick = (r, arr) => arr[Math.floor(r() * arr.length) % arr.length];

// ------------------------------------------------------------ analysis
const FN = 8192;
let fftN = null;
function spectrumFrames(channels, sr, a, b, fn) {
  if (!fftN) fftN = DSP.makeFFT(FN);
  const L = channels[0], R = channels[1] || channels[0];
  const re = new Float64Array(FN), im = new Float64Array(FN);
  const span = Math.max(0, b - a - FN);
  const frames = Math.max(1, Math.min(48, Math.floor(span / 2048) + 1));
  for (let f = 0; f < frames; f++) {
    const s = a + Math.floor((span * f) / Math.max(1, frames - 1 || 1));
    for (let n = 0; n < FN; n++) {
      const i = s + n;
      const w = 0.5 - 0.5 * Math.cos((2 * Math.PI * n) / FN);
      re[n] = i < b && i < L.length ? ((L[i] + R[i]) / 2) * w : 0;
      im[n] = 0;
    }
    fftN(re, im, false);
    fn(re, im);
  }
}

// tuning offset in semitones (-0.5..0.5) — samples pitched by non-whole steps stay in tune
function tuning(channels, sr) {
  const hist = new Float64Array(50);
  spectrumFrames(channels, sr, 0, channels[0].length, (re, im) => {
    for (let k = 2; k < FN / 2 - 1; k++) {
      if ((k * sr) / FN < 220 || (k * sr) / FN > 3000) continue;
      const m = Math.hypot(re[k], im[k]);
      const a = Math.hypot(re[k - 1], im[k - 1]), c = Math.hypot(re[k + 1], im[k + 1]);
      if (m < a || m < c) continue; // spectral peaks only
      // parabolic interpolation on log magnitude for sub-bin frequency
      const la = Math.log(a + 1e-12), lb = Math.log(m + 1e-12), lc = Math.log(c + 1e-12);
      const den = la - 2 * lb + lc;
      const delta = den !== 0 ? (0.5 * (la - lc)) / den : 0;
      const hz = ((k + delta) * sr) / FN;
      const midi = 69 + 12 * Math.log2(hz / 440);
      const dev = midi - Math.round(midi);
      hist[Math.min(49, Math.floor((dev + 0.5) * 50))] += m;
    }
  });
  let best = 0;
  for (let i = 1; i < 50; i++) if (hist[i] > hist[best]) best = i;
  if (hist[best] <= 0) return 0;
  return (best + 0.5) / 50 - 0.5;
}

function chroma(channels, sr, a, b, tune) {
  const c = new Float64Array(12);
  spectrumFrames(channels, sr, a, b, (re, im) => {
    for (let k = 1; k < FN / 2; k++) {
      const hz = (k * sr) / FN;
      if (hz < 60 || hz > 2100) continue;
      const midi = 69 + 12 * Math.log2(hz / 440) - tune;
      const near = Math.round(midi);
      const w = Math.max(0, 1 - 2 * Math.abs(midi - near));
      c[((near % 12) + 12) % 12] += Math.sqrt(Math.hypot(re[k], im[k])) * w;
    }
  });
  const mx = Math.max(...c) || 1;
  return [...c].map((v) => v / mx);
}

const MAJP = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
const MINP = [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];
function corr(a, b) {
  const ma = a.reduce((s, v) => s + v, 0) / 12, mb = b.reduce((s, v) => s + v, 0) / 12;
  let n = 0, da = 0, db = 0;
  for (let i = 0; i < 12; i++) { n += (a[i] - ma) * (b[i] - mb); da += (a[i] - ma) ** 2; db += (b[i] - mb) ** 2; }
  return n / Math.sqrt(da * db || 1);
}
function detectKey(ch) {
  const all = [];
  for (let t = 0; t < 12; t++) {
    const rot = (p) => p.map((_, i) => p[(i - t + 12) % 12]);
    all.push({ tonic: t, mode: 'major', score: corr(ch, rot(MAJP)) });
    all.push({ tonic: t, mode: 'minor', score: corr(ch, rot(MINP)) });
  }
  all.sort((a, b) => b.score - a.score);
  return all[0];
}

const TEMPL: [string, number[]][] = [['maj', [0, 4, 7]], ['min', [0, 3, 7]], ['dom7', [0, 4, 7, 10]], ['maj7', [0, 4, 7, 11]], ['min7', [0, 3, 7, 10]]];
function detectChord(ch, key) {
  let best = null;
  const diat = key ? SCALE[key.mode].map((d) => (d + key.tonic) % 12) : null;
  for (let r = 0; r < 12; r++) {
    for (const [q, iv] of TEMPL) {
      const t = new Array(12).fill(0);
      const wts = [1, 0.9, 0.75, 0.6];
      iv.forEach((d, i) => (t[(r + d) % 12] = wts[i]));
      let dot = 0, na = 0, nb = 0;
      for (let i = 0; i < 12; i++) { dot += ch[i] * t[i]; na += ch[i] * ch[i]; nb += t[i] * t[i]; }
      let s = dot / Math.sqrt(na * nb || 1);
      if (iv.length > 3) s *= 0.95;
      if (diat && iv.every((d) => diat.includes((r + d) % 12))) s *= 1.06;
      if (!best || s > best.s) best = { root: r, q, s };
    }
  }
  return best;
}

function analyze(buf) {
  const ch = DSP.getChannels(buf);
  const sr = buf.sampleRate;
  const tune = tuning(ch, sr);
  const chr = chroma(ch, sr, 0, ch[0].length, tune);
  const key = detectKey(chr);
  return { tune, chroma: chr, key, ch, sr };
}

// ------------------------------------------------------------ generation
// progressions: [semitones above tonic, quality]
const PROG = {
  neosoul: {
    major: [[[2, 'min9'], [7, 'dom13'], [0, 'maj9'], [9, 'min9']], [[5, 'maj9'], [4, 'min7'], [2, 'min9'], [7, 'sus9']], [[0, 'maj9'], [4, 'min7'], [5, 'maj9'], [5, 'min9']]],
    minor: [[[0, 'min9'], [5, 'min9'], [10, 'dom9'], [3, 'maj9']], [[0, 'min11'], [8, 'maj9'], [7, 'min9'], [5, 'min9']], [[0, 'min9'], [3, 'maj9'], [8, 'maj9'], [7, 'dom9']]],
  },
  boombap: {
    major: [[[0, 'maj7'], [9, 'min7'], [2, 'min7'], [7, 'dom9']], [[0, 'maj7'], [5, 'maj7'], [0, 'maj7'], [5, 'maj7']]],
    minor: [[[0, 'min7'], [0, 'min7'], [5, 'min7'], [5, 'min7']], [[0, 'min9'], [8, 'maj7'], [7, 'min7'], [7, 'min7']], [[0, 'min7'], [10, 'maj7'], [8, 'maj7'], [7, 'min7']]],
  },
  dilla: {
    major: [[[0, 'maj9'], [10, 'dom9'], [5, 'min9'], [3, 'maj7']], [[0, 'maj9'], [4, 'min7'], [3, 'maj7'], [2, 'min9']]],
    minor: [[[0, 'min9'], [1, 'maj7'], [10, 'min7'], [8, 'maj9']], [[0, 'min9'], [5, 'dom9'], [10, 'min9'], [3, 'maj7']]],
  },
  house: {
    major: [[[5, 'maj7'], [7, 'add9'], [4, 'min7'], [9, 'min9']], [[0, 'maj9'], [2, 'min9'], [4, 'min7'], [2, 'min9']]],
    minor: [[[0, 'min9'], [5, 'min9'], [10, 'dom9'], [3, 'maj7']], [[0, 'min7'], [8, 'maj7'], [10, 'add9'], [7, 'min7']], [[0, 'min7'], [0, 'min7'], [10, 'dom7'], [8, 'maj7']]],
  },
};
const UPGRADE = {
  neosoul: { maj: 'maj9', min: 'min9', dom7: 'dom13', maj7: 'maj9', min7: 'min11' },
  boombap: { maj: 'maj7', min: 'min7', dom7: 'dom9', maj7: 'maj7', min7: 'min9' },
  dilla: { maj: 'maj9', min: 'min9', dom7: 'dom9', maj7: 'maj9', min7: 'min9' },
  house: { maj: 'add9', min: 'min7', dom7: 'dom7', maj7: 'maj7', min7: 'min9' },
};
const CHORD_RHY = {
  neosoul: [[[0, 3.9]], [[0, 2.4], [2.5, 1.4]], [[0, 3.4], [3.5, 0.45]]],
  boombap: [[[0, 1.5], [2.5, 1.3]], [[0, 1.9], [2.75, 1]]],
  dilla: [[[0, 0.7], [1.75, 0.5], [2.5, 1.3]], [[0.25, 1], [1.75, 0.6], [3, 0.75]]],
  house: [[[0.5, 0.3], [1.5, 0.3], [2.5, 0.3], [3.5, 0.3]], [[0, 0.3], [0.75, 0.3], [1.5, 0.3], [2.5, 0.3], [3.25, 0.4]]],
};
const BASS_RHY = {
  neosoul: [[0, 1.5, 'r'], [2.5, 0.5, '5'], [3.5, 0.45, 'a']],
  boombap: [[0, 1, 'r'], [1.75, 0.5, 'r'], [2.5, 1, '5']],
  dilla: [[0, 0.5, 'r'], [0.75, 0.5, 'r'], [2, 0.25, 'o'], [2.5, 1, 'r']],
  house: [[0.5, 0.4, 'r'], [1.5, 0.4, 'r'], [2.5, 0.4, 'r'], [3.5, 0.4, 'o']],
};
const MEL_RHY = {
  neosoul: [[[0, 1], [1.5, 0.5], [2, 1.5]], [[0.5, 0.5], [1, 0.5], [1.75, 0.75], [3, 1]], [[0, 0.75], [0.75, 0.25], [1, 2]], [[0.5, 1], [2, 0.5], [2.5, 1.4]]],
  boombap: [[[0, 0.5], [0.5, 0.5], [1, 1], [2.5, 0.5], [3, 1]], [[0, 1.5], [2, 0.5], [2.5, 0.5], [3, 0.9]], [[0.5, 0.5], [1, 1.5], [3, 0.9]]],
  dilla: [[[0.25, 0.5], [1, 0.75], [2.25, 0.5], [2.75, 1]], [[0, 0.5], [0.75, 0.5], [1.5, 1.5], [3.25, 0.6]], [[0.5, 0.75], [1.75, 0.25], [2, 1.75]]],
  house: [[[0, 0.25], [0.5, 0.25], [0.75, 0.5], [1.5, 0.5], [2.5, 0.25], [3, 0.5]], [[0.5, 0.5], [1.5, 0.5], [2.5, 0.5], [3.5, 0.4]], [[0, 0.5], [0.75, 0.25], [1, 0.5], [2, 0.5], [2.75, 1]]],
};
const SOUNDS = {
  chords: { neosoul: 'keys', boombap: 'keys', dilla: 'keys', house: 'organ' },
  melody: { neosoul: 'flute', boombap: 'pluck', dilla: 'keys', house: 'pluck' },
};

function voiceChord(root, q, prev, rootless) {
  let iv = Q[q].iv.slice();
  if (rootless && iv.length >= 5) iv = iv.slice(1);
  const pcs = [...new Set(iv.map((d) => (root + d) % 12))];
  let best = null;
  for (let rot = 0; rot < pcs.length; rot++) {
    for (const base of [48, 50, 52, 53, 55, 57]) {
      const order = pcs.slice(rot).concat(pcs.slice(0, rot));
      const notes = [];
      let cur = base - 1;
      for (const pc of order) {
        let m = cur + 1;
        while (m % 12 !== pc) m++;
        notes.push(m);
        cur = m;
      }
      if (notes[0] < 48 || notes[0] > 60 || notes[notes.length - 1] > 79) continue;
      let cost = notes[notes.length - 1] - notes[0] > 19 ? 6 : 0;
      if (prev) {
        const n = Math.min(prev.length, notes.length);
        for (let i = 0; i < n; i++) cost += Math.abs(prev[i] - notes[i]);
      } else cost += Math.abs(notes[0] - 55);
      if (!best || cost < best.cost) best = { notes, cost };
    }
  }
  return best ? best.notes : [root + 48, root + 52, root + 55];
}

/**
 * opts: { style, key:{tonic,mode}, bars (2|4|8), seed, source:'sample'|'key',
 *         sample:{analysis, bpm} (for follow-sample) }
 */
function generate(opts) {
  const r = rngFrom(opts.seed || 1);
  const style = opts.style;
  const { tonic, mode } = opts.key;
  const bars = opts.bars;
  const slots = bars === 8 ? 8 : 4;
  const slotBeats = (bars * 4) / slots;

  // ---- chords per slot
  let prog;
  if (opts.source === 'sample' && opts.analysis) {
    const A = opts.analysis;
    const spb = 60 / opts.bpm;
    const dur = A.ch[0].length / A.sr;
    prog = [];
    for (let i = 0; i < slots; i++) {
      let t0 = (i * slotBeats * spb) % dur;
      let t1 = Math.min(dur, t0 + slotBeats * spb);
      if (t1 - t0 < 0.3) { t0 = 0; t1 = dur; }
      const c = detectChord(chroma(A.ch, A.sr, Math.floor(t0 * A.sr), Math.floor(t1 * A.sr), A.tune), opts.key);
      prog.push([c.root, UPGRADE[style][c.q] || c.q, true]);
    }
  } else {
    const tpl = pick(r, PROG[style][mode]);
    prog = [];
    for (let i = 0; i < slots; i++) {
      const [d, q] = tpl[i % 4];
      prog.push([(tonic + d) % 12, q, false]);
    }
  }
  const chords = prog.map(([root, q], i) => ({ slot: i, t: i * slotBeats, len: slotBeats, root, q, name: chordName(root, q) }));

  const events = [];
  // ---- chord part
  const crhy = pick(r, CHORD_RHY[style]);
  let prevV = null;
  chords.forEach((c) => {
    const v = voiceChord(c.root, c.q, prevV, style !== 'house');
    prevV = v;
    crhy.filter(([t]) => t < c.len).forEach(([t, d], hi) => {
      const strum = style === 'neosoul' || style === 'dilla' ? 0.012 + r() * 0.012 : 0.002;
      v.forEach((m, ni) => events.push({ part: 'chords', t: c.t + t, d: Math.min(d, c.len - t), m, v: (hi ? 0.62 : 0.75) + r() * 0.08, off: ni * strum }));
    });
  });

  // ---- bass
  chords.forEach((c, ci) => {
    const root = 36 + ((c.root - 36 + 120) % 12);
    const next = chords[(ci + 1) % chords.length];
    const nextRoot = 36 + ((next.root - 36 + 120) % 12);
    BASS_RHY[style].filter(([t]) => t < c.len).forEach(([t, d, kind]) => {
      let m = root;
      if (kind === '5') m = root + 7;
      if (kind === 'o') m = root + 12;
      if (kind === 'a') m = nextRoot + (nextRoot > root ? -1 : 1);
      events.push({ part: 'bass', t: c.t + t, d: Math.min(d, c.len - t), m, v: t === 0 ? 0.9 : 0.75 });
    });
  });

  // ---- melody (phrase A A B C, chord tones on the beat, scale steps between)
  const scale = SCALE[mode].map((d) => (d + tonic) % 12);
  const pent = PENT[mode].map((d) => (d + tonic) % 12);
  const motifs = [pick(r, MEL_RHY[style]), pick(r, MEL_RHY[style]), pick(r, MEL_RHY[style])];
  const allowed = (lo, hi, pcs) => { const o = []; for (let m = lo; m <= hi; m++) if (pcs.includes(m % 12)) o.push(m); return o; };
  const scaleNotes = allowed(62, 84, scale);
  const pentNotes = allowed(62, 84, pent);
  let last = 69 + ((tonic - 9 + 12) % 12) - (((tonic - 9 + 12) % 12) > 6 ? 12 : 0);
  let repeats = 0;
  for (let b = 0; b < bars; b++) {
    const phrasePos = b % 4;
    const mot = phrasePos < 2 ? motifs[0] : phrasePos === 2 ? motifs[1] : motifs[2];
    mot.forEach(([t, d], ni) => {
      const beat = b * 4 + t;
      const ch = chords[Math.min(chords.length - 1, Math.floor(beat / slotBeats))];
      const tones = Q[ch.q].iv.map((x) => (ch.root + x) % 12);
      const strong = Math.abs(t - Math.round(t)) < 0.01;
      let pool = strong ? allowed(62, 84, tones) : (r() < 0.7 ? pentNotes : scaleNotes);
      if (!strong) { // passing notes must not rub a half-step against the chord (borrowed chords)
        const safe = pool.filter((m) => tones.includes(m % 12) || !tones.some((pc) => Math.abs(((m - pc + 18) % 12) - 6) === 1));
        if (safe.length) pool = safe;
      }
      const ending = phrasePos === 3 && ni === mot.length - 1;
      let cands = pool.filter((m) => Math.abs(m - last) <= (strong ? 7 : 4));
      if (!cands.length) cands = pool;
      if (ending) {
        const res = allowed(62, 84, [tonic, (ch.root) % 12]);
        cands = res.length ? res : cands;
      }
      cands.sort((a, b2) => Math.abs(a - last) - Math.abs(b2 - last) + (r() - 0.5) * 3);
      let m = cands[Math.min(cands.length - 1, Math.floor(r() * Math.min(3, cands.length)))];
      if (m === last && ++repeats > 1) { m = cands.find((x) => x !== last) || m; repeats = 0; }
      if (m !== last) repeats = 0;
      last = m;
      events.push({ part: 'melody', t: beat, d: ending ? Math.max(0.125, Math.min(4 - t, Math.max(d, 1))) : d, m, v: strong ? 0.85 : 0.68 + r() * 0.1 });
    });
  }

  events.sort((a, b) => a.t - b.t);
  // index by 16th step for the sequencer
  const byStep = {};
  events.forEach((e) => {
    const st = Math.floor(e.t * 4 + 1e-6);
    e.frac = e.t * 4 - st;
    (byStep[st] = byStep[st] || []).push(e);
  });
  return {
    bars, chords, events, byStep, style, key: opts.key, slotBeats,
    sounds: { chords: SOUNDS.chords[style], melody: SOUNDS.melody[style] },
    fromSample: opts.source === 'sample' && !!opts.analysis,
  };
}

// ------------------------------------------------------------ synth voices
function voice(ctx, dest, inst, midi, when, dur, vel = 0.8, tune = 0) {
  const f = 440 * Math.pow(2, (midi - 69 + tune) / 12);
  const end = when + Math.max(0.03, dur);
  const amp = ctx.createGain();
  amp.connect(dest);
  const g = amp.gain;
  const osc = (type, freq, detune = 0) => {
    const o = ctx.createOscillator();
    o.type = type; o.frequency.value = freq; o.detune.value = detune;
    return o;
  };
  const stopAll = (nodes, t) => nodes.forEach((n) => { n.start(when); n.stop(t); });

  if (inst === 'keys') { // electric piano: 2-op FM + a short "tine"
    const car = osc('sine', f);
    const mod = osc('sine', f);
    const mg = ctx.createGain();
    mg.gain.setValueAtTime(f * 2.2 * vel, when);
    mg.gain.setTargetAtTime(f * 0.35, when, 0.25);
    mod.connect(mg); mg.connect(car.frequency);
    const tine = osc('sine', f * 14);
    const tg = ctx.createGain();
    tg.gain.setValueAtTime(f * 0.9, when);
    tg.gain.setTargetAtTime(0, when, 0.02);
    tine.connect(tg); tg.connect(car.frequency);
    car.connect(amp);
    const pk = 0.22 * vel * (midi < 55 ? 1.15 : 1);
    g.setValueAtTime(0, when);
    g.linearRampToValueAtTime(pk, when + 0.004);
    g.setTargetAtTime(pk * 0.35, when + 0.004, 0.9);
    g.setTargetAtTime(0, end, 0.12);
    stopAll([car, mod, tine], end + 0.8);
  } else if (inst === 'pad') {
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass'; lp.frequency.value = 900 + vel * 1500; lp.Q.value = 0.4;
    lp.connect(amp);
    const a = osc('sawtooth', f, -8), b = osc('sawtooth', f, 8);
    a.connect(lp); b.connect(lp);
    const atk = Math.min(0.25, Math.max(0.005, end - when));
    g.setValueAtTime(0, when);
    g.linearRampToValueAtTime(0.09 * vel, when + atk);
    g.setTargetAtTime(0, Math.max(when + atk, end), 0.35);
    stopAll([a, b], Math.max(when + atk, end) + 2);
  } else if (inst === 'organ') {
    [[1, 1], [2, 0.6], [3, 0.35], [4, 0.25], [6, 0.12]].forEach(([h, w]) => {
      const o = osc('sine', f * h);
      const og = ctx.createGain(); og.gain.value = w;
      o.connect(og); og.connect(amp);
      o.start(when); o.stop(end + 0.3);
    });
    g.setValueAtTime(0, when);
    g.linearRampToValueAtTime(0.1 * vel, when + 0.004);
    g.setTargetAtTime(0.06 * vel, when + 0.004, 0.08);
    g.setTargetAtTime(0, end, 0.03);
  } else if (inst === 'pluck') {
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass'; lp.Q.value = 2;
    lp.frequency.setValueAtTime(5000, when);
    lp.frequency.setTargetAtTime(700, when, 0.08);
    lp.connect(amp);
    const o = osc('sawtooth', f), o2 = osc('triangle', f * 2);
    const o2g = ctx.createGain(); o2g.gain.value = 0.3;
    o.connect(lp); o2.connect(o2g); o2g.connect(lp);
    g.setValueAtTime(0, when);
    g.linearRampToValueAtTime(0.16 * vel, when + 0.003);
    g.setTargetAtTime(0.04 * vel, when + 0.003, 0.18);
    g.setTargetAtTime(0, end, 0.06);
    stopAll([o, o2], end + 0.5);
  } else if (inst === 'flute') {
    const o = osc('sine', f), o2 = osc('triangle', f);
    const o2g = ctx.createGain(); o2g.gain.value = 0.25;
    const lfo = osc('sine', 5.2), lg = ctx.createGain();
    lg.gain.setValueAtTime(0, when); lg.gain.linearRampToValueAtTime(7, when + 0.35);
    lfo.connect(lg); lg.connect(o.detune); lg.connect(o2.detune);
    o.connect(amp); o2.connect(o2g); o2g.connect(amp);
    const atk = Math.min(0.05, Math.max(0.005, end - when));
    g.setValueAtTime(0, when);
    g.linearRampToValueAtTime(0.17 * vel, when + atk);
    g.setTargetAtTime(0, Math.max(when + atk, end), 0.07);
    stopAll([o, o2, lfo], Math.max(when + atk, end) + 0.5);
  } else { // bass
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass'; lp.frequency.value = 520; lp.Q.value = 0.8;
    lp.connect(amp);
    const o = osc('sine', f), o2 = osc('sawtooth', f);
    const o2g = ctx.createGain(); o2g.gain.value = 0.22;
    o.connect(amp); o2.connect(o2g); o2g.connect(lp);
    g.setValueAtTime(0, when);
    g.linearRampToValueAtTime(0.42 * vel, when + 0.006);
    g.setTargetAtTime(0.32 * vel, when + 0.006, 0.2);
    g.setTargetAtTime(0, end, 0.04);
    stopAll([o, o2], end + 0.4);
  }
}

// ------------------------------------------------------------ MIDI
function midiFile(result, bpm, layers) {
  const PPQ = 480;
  const vlq = (n) => { n = Math.max(0, Math.round(n)); const b = [n & 0x7f]; while ((n >>>= 7)) b.unshift((n & 0x7f) | 0x80); return b; };
  const str = (s) => [...s].map((c) => c.charCodeAt(0) & 0x7f);
  const track = (bytes) => { const l = bytes.length; return [...str('MTrk'), (l >>> 24) & 255, (l >>> 16) & 255, (l >>> 8) & 255, l & 255, ...bytes]; };
  const us = Math.round(60000000 / bpm);
  const t0 = [0, 0xff, 0x51, 3, (us >> 16) & 255, (us >> 8) & 255, us & 255, 0, 0xff, 0x58, 4, 4, 2, 24, 8, 0, 0xff, 0x2f, 0];
  const tracks = [track(t0)];
  const parts: [string, string, number, number][] = [['chords', 'Chords', 0, 4], ['melody', 'Melody', 1, 73], ['bass', 'Bass', 2, 33]];
  for (const [part, name, chn, prog] of parts) {
    if (!layers[part]) continue;
    const notes = result.events.filter((e) => e.part === part).map((e) => {
      const on = Math.max(0, Math.round((e.t + ((e.off || 0) * bpm) / 60) * PPQ));
      const off = Math.max(on + 1, Math.round((e.t + e.d) * PPQ));
      const vel = Math.max(1, Math.min(127, Math.round(e.v * 127)));
      return { m: e.m, on, off, vel };
    }).sort((a, b) => a.on - b.on || a.m - b.m);
    const active = new Map<number, { m: number; on: number; off: number; vel: number }>();
    for (const cur of notes) {
      const prev = active.get(cur.m);
      if (prev && prev.off > cur.on) prev.off = Math.max(prev.on + 1, cur.on);
      active.set(cur.m, cur);
    }
    const ev = [];
    for (const cur of notes) ev.push([cur.on, 0x90 | chn, cur.m, cur.vel], [cur.off, 0x80 | chn, cur.m, 0]);
    ev.sort((a, b) => a[0] - b[0] || (a[1] & 0xf0) - (b[1] & 0xf0));
    const bytes = [0, 0xff, 0x03, name.length, ...str(name), 0, 0xc0 | chn, prog];
    let last = 0;
    ev.forEach(([t, st, n, v]) => { bytes.push(...vlq(t - last), st, n, v); last = t; });
    const endT = result.bars * 4 * PPQ;
    bytes.push(...vlq(Math.max(0, endT - last)), 0xff, 0x2f, 0);
    tracks.push(track(bytes));
  }
  const hdr = [...str('MThd'), 0, 0, 0, 6, 0, 1, 0, tracks.length, (PPQ >> 8) & 255, PPQ & 255];
  return new Uint8Array([...hdr, ...tracks.flat()]);
}

const keyName = (k) => `${NOTE[k.tonic]} ${k.mode === 'major' ? 'maj' : 'min'}`;
const CrateKeys = { NOTE, analyze, generate, voice, midiFile, keyName, chordName, SOUNDS };
export default CrateKeys;
