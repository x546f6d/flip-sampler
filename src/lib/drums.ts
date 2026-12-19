// FLIP Sampler — drum kits. Every sound is synthesized in the browser (no downloads, no licensing
// worries), then dirtied up per kit: saturation, low-pass, bit/sample-rate reduction, a bit of room.

const ROWS = ['kick', 'snare', 'hat', 'open', 'perc1', 'perc2'];

function noise(oc, dur) {
  const b = oc.createBuffer(1, Math.ceil(dur * oc.sampleRate), oc.sampleRate);
  const d = b.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  const s = oc.createBufferSource();
  s.buffer = b;
  return s;
}
function env(oc, peak, attack, decay, t = 0) {
  const g = oc.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(peak, t + attack);
  g.gain.setTargetAtTime(0.0001, t + attack, decay / 4);
  return g;
}
function filt(oc, type, freq, Q = 0.7) {
  const f = oc.createBiquadFilter();
  f.type = type;
  f.frequency.value = freq;
  f.Q.value = Q;
  return f;
}
function shaper(oc, drive) {
  const ws = oc.createWaveShaper();
  const n = 2048;
  const curve = new Float32Array(n);
  const k = Math.tanh(drive);
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1;
    curve[i] = Math.tanh(x * drive) / k;
  }
  ws.curve = curve;
  ws.oversample = '2x';
  return ws;
}
function room(oc, size = 0.5) {
  const len = Math.ceil(oc.sampleRate * size);
  const b = oc.createBuffer(2, len, oc.sampleRate);
  for (let c = 0; c < 2; c++) {
    const d = b.getChannelData(c);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3.5);
  }
  const cv = oc.createConvolver();
  cv.buffer = b;
  return cv;
}
// chain helper: connect a->b->c..., returns last
const chain = (...n) => { for (let i = 0; i < n.length - 1; i++) n[i].connect(n[i + 1]); return n[n.length - 1]; };

// ---------- voices ----------
const voices = {
  kick(oc, out, p) {
    const o = oc.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(p.f0, 0);
    o.frequency.exponentialRampToValueAtTime(p.f1, p.pd);
    const g = env(oc, 1, 0.002, p.ad);
    const sh = shaper(oc, p.drive);
    const lp = filt(oc, 'lowpass', p.lp);
    chain(o, g, sh, lp, out);
    o.start(0);
    if (p.click) {
      const n = noise(oc, 0.02);
      chain(n, filt(oc, 'lowpass', 3500), env(oc, p.click, 0.0005, 0.012), sh);
      n.start(0);
    }
    if (p.sub) {
      const s = oc.createOscillator();
      s.frequency.value = p.f1;
      chain(s, env(oc, p.sub, 0.01, p.ad * 1.2), lp);
      s.start(0);
    }
  },
  snare(oc, out, p) {
    const mix = oc.createGain();
    const sh = shaper(oc, p.drive || 1.2);
    chain(mix, sh, filt(oc, 'lowpass', p.lp || 12000), out);
    const t = oc.createOscillator();
    t.type = 'triangle';
    t.frequency.setValueAtTime(p.tone * 1.25, 0);
    t.frequency.exponentialRampToValueAtTime(p.tone, 0.03);
    chain(t, env(oc, p.toneAmt ?? 0.7, 0.001, p.toneDecay), mix);
    t.start(0);
    const n = noise(oc, p.noiseDecay * 3 + 0.1);
    chain(n, filt(oc, 'highpass', p.hp), filt(oc, 'bandpass', p.bp, 0.6), env(oc, p.noiseAmt ?? 1, 0.001, p.noiseDecay), mix);
    n.start(0);
    if (p.clapLayer) voices.clap(oc, mix, { bp: 1500, decay: 0.15, amt: p.clapLayer });
    if (p.room) {
      const r = room(oc, 0.35);
      const w = oc.createGain();
      w.gain.value = p.room;
      chain(mix, r, w, out);
    }
  },
  hat(oc, out, p) {
    const mix = oc.createGain();
    if (p.metallic) {
      const ratios = [2, 3, 4.16, 5.43, 6.79, 8.21];
      ratios.forEach((r) => {
        const o = oc.createOscillator();
        o.type = 'square';
        o.frequency.value = 40 * r * (p.tune || 1);
        const g = oc.createGain();
        g.gain.value = 0.18;
        chain(o, g, mix);
        o.start(0);
      });
    }
    const n = noise(oc, p.decay * 4 + 0.05);
    const ng = oc.createGain();
    ng.gain.value = p.metallic ? 0.5 : 1;
    chain(n, ng, mix);
    n.start(0);
    chain(mix, filt(oc, 'highpass', p.hp || 7000), filt(oc, 'bandpass', p.bp || 10000, 0.5),
      env(oc, p.amt ?? 0.8, 0.001, p.decay), filt(oc, 'lowpass', p.lp || 16000), out);
  },
  clap(oc, out, p) {
    const n = noise(oc, 0.6);
    const g = oc.createGain();
    g.gain.setValueAtTime(0, 0);
    const a = p.amt ?? 1;
    [0, 0.011, 0.023, 0.034].forEach((t, i) => {
      g.gain.setValueAtTime(a, t);
      g.gain.setTargetAtTime(0.0001, t + 0.001, i === 3 ? p.decay / 4 : 0.003);
    });
    chain(n, filt(oc, 'highpass', 600), filt(oc, 'bandpass', p.bp, 1.2), g, out);
    n.start(0);
    if (p.room) {
      const r = room(oc, 0.4);
      const w = oc.createGain();
      w.gain.value = p.room;
      chain(g, r, w, out);
    }
  },
  rim(oc, out, p) {
    const o = oc.createOscillator();
    o.type = 'triangle';
    o.frequency.value = p.f || 1700;
    chain(o, env(oc, 0.8, 0.0005, 0.025), filt(oc, 'highpass', 400), out);
    o.start(0);
    const o2 = oc.createOscillator();
    o2.type = 'square';
    o2.frequency.value = (p.f || 1700) * 0.29;
    chain(o2, env(oc, 0.35, 0.0005, 0.018), filt(oc, 'bandpass', 900, 2), out);
    o2.start(0);
    const n = noise(oc, 0.05);
    chain(n, filt(oc, 'bandpass', 4000, 1.5), env(oc, 0.5, 0.0005, 0.01), out);
    n.start(0);
  },
  shaker(oc, out, p) {
    const n = noise(oc, 0.3);
    chain(n, filt(oc, 'highpass', 4500), filt(oc, 'bandpass', p.bp || 7000, 0.9),
      env(oc, p.amt ?? 0.6, p.attack || 0.012, p.decay || 0.07), out);
    n.start(0);
  },
  snap(oc, out, p) {
    const n = noise(oc, 0.2);
    const g = env(oc, 1, 0.0005, 0.045);
    chain(n, filt(oc, 'bandpass', 2600, 3), g, out);
    n.start(0);
    const r = room(oc, 0.5);
    const w = oc.createGain();
    w.gain.value = p.room ?? 0.35;
    chain(g, r, w, out);
  },
};

// ---------- kits ----------
// lofi: { bits, down (sample-hold factor), lp }
const KITS = {
  neosoul: {
    name: 'Neo Soul',
    labels: ['Kick', 'Snare', 'Hat', 'Open', 'Snap', 'Shaker'],
    bpm: 82, swing: 62, humanize: 6,
    lofi: { bits: 14, down: 1, lp: 9000 },
    sounds: [
      ['kick', { f0: 105, f1: 44, pd: 0.09, ad: 0.65, click: 0.12, drive: 1.4, lp: 1900, sub: 0.35 }, 0.9],
      ['snare', { tone: 205, toneDecay: 0.1, noiseDecay: 0.26, bp: 1500, hp: 250, room: 0.35, drive: 1.1, lp: 7000, noiseAmt: 0.8 }, 0.9],
      ['hat', { decay: 0.045, lp: 7500, hp: 6000, amt: 0.6 }, 0.5],
      ['hat', { decay: 0.45, lp: 7000, hp: 5500, amt: 0.5 }, 0.45],
      ['snap', { room: 0.4 }, 0.7],
      ['shaker', { amt: 0.5, attack: 0.02, decay: 0.08, bp: 6500 }, 0.4],
    ],
    groove: {
      kick:  'x..g.....x.x....',
      snare: '....x..g....x..g',
      hat:   'x.g.x.g.x.g.x.gg',
      open:  '..............g.',
      perc1: '....g.......g...',
      perc2: 'gggggggggggggggg',
    },
  },
  boombap: {
    name: 'Boom Bap',
    labels: ['Kick', 'Snare', 'Hat', 'Open', 'Rim', 'Shaker'],
    bpm: 90, swing: 58, humanize: 3,
    lofi: { bits: 12, down: 2, lp: 11000 },
    sounds: [
      ['kick', { f0: 140, f1: 46, pd: 0.07, ad: 0.5, click: 0.5, drive: 2.6, lp: 5000, sub: 0.2 }, 1],
      ['snare', { tone: 185, toneDecay: 0.09, noiseDecay: 0.2, bp: 2000, hp: 350, room: 0.25, drive: 2.2, lp: 9000 }, 0.95],
      ['hat', { decay: 0.06, lp: 9500, hp: 7000, amt: 0.7 }, 0.55],
      ['hat', { decay: 0.32, lp: 9000, hp: 6500, amt: 0.6 }, 0.5],
      ['rim', { f: 1650 }, 0.6],
      ['shaker', { amt: 0.5, decay: 0.06 }, 0.4],
    ],
    groove: {
      kick:  'x......x..x.....',
      snare: '....x.......x...',
      hat:   'x.x.x.x.x.x.x.x.',
      open:  '..............g.',
      perc1: '...........g....',
      perc2: '................',
    },
  },
  dilla: {
    name: 'Dilla Feel',
    labels: ['Kick', 'Snare', 'Hat', 'Open', 'Clap', 'Rim'],
    bpm: 88, swing: 66, humanize: 14,
    lofi: { bits: 10, down: 3, lp: 8000 },
    sounds: [
      ['kick', { f0: 120, f1: 50, pd: 0.05, ad: 0.4, click: 0.7, drive: 4, lp: 4000, sub: 0.25 }, 1],
      ['snare', { tone: 190, toneDecay: 0.07, noiseDecay: 0.17, bp: 1700, hp: 300, room: 0.15, drive: 3, lp: 7500, clapLayer: 0.6 }, 0.95],
      ['hat', { decay: 0.05, lp: 6500, hp: 5000, amt: 0.75 }, 0.55],
      ['hat', { decay: 0.28, lp: 6500, hp: 5000, amt: 0.6 }, 0.5],
      ['clap', { bp: 1300, decay: 0.2, room: 0.2 }, 0.75],
      ['rim', { f: 1500 }, 0.55],
    ],
    groove: {
      kick:  'x.....x..x.g....',
      snare: '....x.......x.g.',
      hat:   'x.xg..x.x.xg..x.',
      open:  '....g...........',
      perc1: '....g.......g...',
      perc2: '.......g......g.',
    },
  },
  house: {
    name: 'House',
    labels: ['Kick', 'Clap', 'Hat', 'Open', 'Rim', 'Shaker'],
    bpm: 122, swing: 54, humanize: 0,
    lofi: null,
    sounds: [
      ['kick', { f0: 230, f1: 52, pd: 0.045, ad: 0.42, click: 0.6, drive: 1.6, lp: 14000, sub: 0.3 }, 1],
      ['clap', { bp: 1200, decay: 0.22, room: 0.3 }, 0.85],
      ['hat', { decay: 0.05, hp: 8000, bp: 10500, metallic: true, amt: 0.7 }, 0.5],
      ['hat', { decay: 0.3, hp: 7500, bp: 10000, metallic: true, amt: 0.6 }, 0.5],
      ['rim', { f: 1750 }, 0.5],
      ['shaker', { amt: 0.55, decay: 0.05, bp: 8000 }, 0.4],
    ],
    groove: {
      kick:  'x...x...x...x...',
      snare: '....x.......x...',
      hat:   'g.g.g.g.g.g.g.g.',
      open:  '..x...x...x...x.',
      perc1: '...g.......g..g.',
      perc2: 'gggggggggggggggg',
    },
  },
};

function lofi(buf, cfg) {
  if (!cfg) return;
  const down = Math.max(1, Math.round(cfg.down * (buf.sampleRate / 44100)));
  for (let c = 0; c < buf.numberOfChannels; c++) {
    const d = buf.getChannelData(c);
    const q = Math.pow(2, cfg.bits - 1);
    let hold = 0;
    for (let i = 0; i < d.length; i++) {
      if (i % down === 0) hold = Math.round(d[i] * q) / q;
      d[i] = hold;
    }
  }
}
function normalize(buf, peak) {
  let m = 0;
  for (let c = 0; c < buf.numberOfChannels; c++) {
    const d = buf.getChannelData(c);
    for (let i = 0; i < d.length; i++) m = Math.max(m, Math.abs(d[i]));
  }
  if (m < 1e-6) return;
  const g = peak / m;
  for (let c = 0; c < buf.numberOfChannels; c++) {
    const d = buf.getChannelData(c);
    for (let i = 0; i < d.length; i++) d[i] *= g;
    const f = Math.min(256, d.length);
    for (let i = 0; i < f; i++) d[d.length - 1 - i] *= i / f;
  }
}
function trimTail(buf, ctx) {
  let end = 0;
  for (let c = 0; c < buf.numberOfChannels; c++) {
    const d = buf.getChannelData(c);
    let e = d.length - 1;
    while (e > end && Math.abs(d[e]) < 0.0008) e--;
    if (e > end) end = e;
  }
  end = Math.min(buf.length, end + 64);
  const out = ctx.createBuffer(buf.numberOfChannels, Math.max(1, end), buf.sampleRate);
  const f = Math.min(64, end);
  for (let c = 0; c < buf.numberOfChannels; c++) {
    const seg = buf.getChannelData(c).slice(0, end);
    for (let i = 0; i < f; i++) seg[end - 1 - i] *= i / f;
    out.copyToChannel(seg, c);
  }
  return out;
}

async function renderSound(ctx, type, params, gain, lofiCfg) {
  const sr = ctx.sampleRate;
  const dur = type === 'kick' ? 1.0 : type === 'hat' ? Math.max(0.25, params.decay * 5) : 0.8;
  const oc = new OfflineAudioContext(2, Math.ceil(dur * sr), sr);
  const bus = oc.createGain();
  let tail = bus;
  if (lofiCfg && lofiCfg.lp) tail = chain(bus, filt(oc, 'lowpass', lofiCfg.lp));
  tail.connect(oc.destination);
  voices[type](oc, bus, params);
  const buf = await oc.startRendering();
  lofi(buf, lofiCfg);
  normalize(buf, gain * 0.9);
  return trimTail(buf, ctx);
}

const cache: Record<string, Promise<AudioBuffer[]>> = {};
async function loadKit(ctx, id) {
  const key = `${id}:${ctx.sampleRate}`;
  if (!cache[key]) {
    const k = KITS[id];
    cache[key] = Promise.all(k.sounds.map(([t, p, g]) => renderSound(ctx, t, p, g, k.lofi))).catch((e) => {
      delete cache[key];
      throw e;
    });
  }
  return (await cache[key]).slice();
}

function parseGroove(g) {
  // 'x' = full hit (2), 'g' = ghost/soft hit (1), '.' = off
  const out = {};
  ROWS.forEach((r) => {
    out[r] = (g[r] || '').padEnd(16, '.').slice(0, 16).split('').map((ch) => (ch === 'x' ? 2 : ch === 'g' ? 1 : 0));
  });
  return out;
}

// Guess which row a file belongs to from its name
function rowForName(name) {
  const n = name.toLowerCase();
  if (/(kick|kik|(?<![a-z])bd(?![a-z])|bass ?drum|808)/.test(n)) return 'kick';
  if (/(open|(?<![a-z])oh{1,2}(?![a-z]))/.test(n)) return 'open';
  if (/(hat|(?<![a-z])(hh|chh)(?![a-z])|closed)/.test(n)) return 'hat';
  if (/(snare|snr|(?<![a-z])sd(?![a-z]))/.test(n)) return 'snare';
  if (/(clap|clp|rim|snap|stick)/.test(n)) return 'perc1';
  if (/(shak|perc|tamb|conga|bongo|cowbell|tom)/.test(n)) return 'perc2';
  return null;
}

const CrateDrums = { ROWS, KITS, loadKit, parseGroove, rowForName };
export default CrateDrums;
