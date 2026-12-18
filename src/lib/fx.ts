// FLIP Sampler — FX rack: saturation (+bit crush) -> lo-fi (wow, flutter, crackle, hiss)
// -> tempo-synced tape delay -> reverb. The same build() runs live and inside OfflineAudioContext
// for exports, so renders match playback. Sidechain ducking settings live here too (applied per bus).

const DIVS: [string, number][] = [['1/16', 0.25], ['1/8', 0.5], ['1/8D', 0.75], ['1/4', 1], ['1/4D', 1.5], ['1/2', 2]];
const DEFAULTS = {
  sat: { on: false, drive: 35, tone: 70, bits: 16 },
  lofi: { on: false, crackle: 40, hiss: 20, wow: 25, flutter: 15 },
  delay: { on: false, div: 2, feedback: 35, mix: 30, tone: 55 },
  reverb: { on: false, size: 45, tone: 60, mix: 25 },
  side: { on: false, depth: 60, release: 35, sample: true, keys: true },
  route: { sample: true, drums: false, keys: true },
};

// seeded RNG so live playback and exports sound identical
const rng = (seed) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

function satCurve(drive) {
  const n = 4096;
  const c = new Float32Array(n);
  const k = 1 + (drive / 100) * 14;
  const bias = 0.15 * (drive / 100); // a little asymmetry = tape/tube warmth
  let mx = 0;
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1;
    c[i] = Math.tanh(k * x + bias) - Math.tanh(bias);
    mx = Math.max(mx, Math.abs(c[i]));
  }
  for (let i = 0; i < n; i++) c[i] /= mx;
  return c;
}
function bitsCurve(bits) {
  const n = 16384;
  const c = new Float32Array(n);
  const q = Math.pow(2, bits - 1);
  for (let i = 0; i < n; i++) { const x = (i / (n - 1)) * 2 - 1; c[i] = Math.round(x * q) / q; }
  return c;
}
const reverbSeconds = (size) => 0.4 + (size / 100) * 5.6;
function impulse(ctx, size) {
  const secs = reverbSeconds(size);
  const len = Math.ceil(secs * ctx.sampleRate);
  const b = ctx.createBuffer(2, len, ctx.sampleRate);
  const pre = Math.floor(0.012 * ctx.sampleRate);
  for (let c = 0; c < 2; c++) {
    const r = rng(1234 + c * 77);
    const d = b.getChannelData(c);
    for (let i = pre; i < len; i++) {
      const x = (i - pre) / (len - pre);
      d[i] = (r() * 2 - 1) * Math.exp(-6.9 * x) * Math.min(1, (i - pre) / (0.004 * ctx.sampleRate));
    }
  }
  return b;
}
function crackleBuffer(ctx) {
  const sr = ctx.sampleRate, len = Math.floor(sr * 4.1);
  const b = ctx.createBuffer(2, len, sr);
  const r = rng(99);
  for (let c = 0; c < 2; c++) {
    const d = b.getChannelData(c);
    let lp = 0;
    for (let i = 0; i < len; i++) { lp += (r() * 2 - 1 - lp) * 0.02; d[i] = lp * 0.25; } // low rumble
    const pops = Math.floor(4.1 * 26);
    for (let p = 0; p < pops; p++) {
      const at = Math.floor(r() * (len - 400));
      const amp = Math.pow(r(), 3) * 0.9 * (r() < 0.5 ? -1 : 1);
      const dec = 20 + r() * 120;
      for (let i = 0; i < 300; i++) d[at + i] += amp * Math.exp(-i / dec) * (i < 2 ? 1 : r() * 2 - 1);
    }
  }
  return b;
}
function hissBuffer(ctx) {
  const sr = ctx.sampleRate, len = Math.floor(sr * 3.3);
  const b = ctx.createBuffer(2, len, sr);
  const r = rng(7);
  for (let c = 0; c < 2; c++) {
    const d = b.getChannelData(c);
    let b0 = 0, b1 = 0, b2 = 0;
    for (let i = 0; i < len; i++) { // pink-ish noise
      const w = r() * 2 - 1;
      b0 = 0.997 * b0 + w * 0.029; b1 = 0.985 * b1 + w * 0.032; b2 = 0.95 * b2 + w * 0.048;
      d[i] = (b0 + b1 + b2 + w * 0.02) * 0.5;
    }
  }
  return b;
}
const toneHz = (t) => 400 * Math.pow(2, (t / 100) * 5.6); // 400 Hz .. ~19 kHz

function build(ctx) {
  const G = (v = 1) => { const g = ctx.createGain(); g.gain.value = v; return g; };
  const input = G(), output = G();

  // saturation
  const satDry = G(1), satWet = G(0), pre = G(1), post = G(1), satOut = G();
  const shaper = ctx.createWaveShaper(); shaper.oversample = '4x';
  const crush = ctx.createWaveShaper();
  const satTone = ctx.createBiquadFilter(); satTone.type = 'lowpass'; satTone.Q.value = 0.6;
  input.connect(satDry); satDry.connect(satOut);
  input.connect(pre); pre.connect(shaper); shaper.connect(crush); crush.connect(satTone); satTone.connect(post); post.connect(satWet); satWet.connect(satOut);

  // lo-fi: wow/flutter = modulated short delay; crackle + hiss = looped noise beds
  const lofiDry = G(1), lofiWet = G(0), lofiOut = G();
  const wobble = ctx.createDelay(0.1);
  wobble.delayTime.value = 0.008;
  const wowLfo = ctx.createOscillator(); wowLfo.frequency.value = 0.55;
  const flutLfo = ctx.createOscillator(); flutLfo.frequency.value = 7.3;
  const wowAmt = G(0), flutAmt = G(0);
  wowLfo.connect(wowAmt); wowAmt.connect(wobble.delayTime);
  flutLfo.connect(flutAmt); flutAmt.connect(wobble.delayTime);
  wowLfo.start(0); flutLfo.start(0);
  const age = ctx.createBiquadFilter(); age.type = 'lowpass'; age.frequency.value = 11000;
  satOut.connect(lofiDry); lofiDry.connect(lofiOut);
  satOut.connect(wobble); wobble.connect(age); age.connect(lofiWet); lofiWet.connect(lofiOut);
  const noiseGate = G(1);
  const crackle = ctx.createBufferSource(); crackle.buffer = crackleBuffer(ctx); crackle.loop = true;
  const hiss = ctx.createBufferSource(); hiss.buffer = hissBuffer(ctx); hiss.loop = true;
  const crackleAmt = G(0), hissAmt = G(0);
  const hissHP = ctx.createBiquadFilter(); hissHP.type = 'highpass'; hissHP.frequency.value = 2500;
  crackle.connect(crackleAmt); crackleAmt.connect(noiseGate);
  hiss.connect(hissHP); hissHP.connect(hissAmt); hissAmt.connect(noiseGate);
  noiseGate.connect(lofiOut);
  crackle.start(0); hiss.start(0);

  // delay
  const dly = ctx.createDelay(4);
  const dSend = G(0), fb = G(0), dWet = G(0), dOut = G();
  const dLP = ctx.createBiquadFilter(); dLP.type = 'lowpass';
  const dHP = ctx.createBiquadFilter(); dHP.type = 'highpass'; dHP.frequency.value = 160;
  lofiOut.connect(dOut);
  lofiOut.connect(dSend); dSend.connect(dly); dly.connect(dLP); dLP.connect(dHP); dHP.connect(fb); fb.connect(dly);
  dHP.connect(dWet); dWet.connect(dOut);

  // reverb
  const conv = ctx.createConvolver();
  const rLP = ctx.createBiquadFilter(); rLP.type = 'lowpass';
  const rSend = G(0), rWet = G(0);
  dOut.connect(output);
  dOut.connect(rSend); rSend.connect(conv); conv.connect(rLP); rLP.connect(rWet); rWet.connect(output);

  const cache: Record<string, any> = {};
  const live = !(ctx instanceof OfflineAudioContext);
  const setP = (param, v) => { if (live) param.setTargetAtTime(v, ctx.currentTime, 0.015); else param.value = v; };

  function set(p, bpm) {
    const s = p.sat;
    if (cache.drive !== s.drive) { shaper.curve = satCurve(s.drive); cache.drive = s.drive; }
    if (cache.bits !== s.bits) { crush.curve = s.bits >= 16 ? null : bitsCurve(s.bits); cache.bits = s.bits; }
    setP(satTone.frequency, toneHz(s.tone));
    setP(pre.gain, 1 + s.drive / 40);
    setP(post.gain, 1 / (1 + (s.drive / 100) * 1.2)); // keep level roughly constant as drive goes up
    setP(satDry.gain, s.on ? 0 : 1);
    setP(satWet.gain, s.on ? 1 : 0);

    const l = p.lofi;
    setP(lofiDry.gain, l.on ? 0 : 1);
    setP(lofiWet.gain, l.on ? 1 : 0);
    setP(wowAmt.gain, (l.wow / 100) * 0.0035);
    setP(flutAmt.gain, (l.flutter / 100) * 0.0005);
    setP(crackleAmt.gain, l.on ? Math.pow(l.crackle / 100, 1.5) * 0.35 : 0);
    setP(hissAmt.gain, l.on ? Math.pow(l.hiss / 100, 1.5) * 0.12 : 0);
    setP(age.frequency, 18000 - (l.wow + l.flutter) * 45);

    const d = p.delay;
    setP(dSend.gain, d.on ? 1 : 0);
    setP(dly.delayTime, Math.min(3.9, (60 / bpm) * DIVS[d.div][1]));
    setP(dLP.frequency, toneHz(d.tone));
    setP(fb.gain, d.on ? Math.min(0.95, d.feedback / 100) : 0);
    setP(dWet.gain, d.on ? (d.mix / 100) * 1.2 : 0);

    const r = p.reverb;
    setP(rSend.gain, r.on ? 1 : 0);
    if (r.on && cache.size !== r.size) { conv.buffer = impulse(ctx, r.size); cache.size = r.size; }
    setP(rLP.frequency, toneHz(r.tone));
    setP(rWet.gain, r.on ? (r.mix / 100) * 1.4 : 0);
  }
  // crackle/hiss only while something is playing (no constant noise while you browse)
  const noise = (active, stopAt?: number) => {
    if (!live && active && stopAt != null) {
      noiseGate.gain.setValueAtTime(1, 0);
      noiseGate.gain.setValueAtTime(0, stopAt);
    } else setP(noiseGate.gain, active ? 1 : 0);
  };

  return { input, output, set, noise };
}

function tailSeconds(p, bpm) {
  let t = 0.05;
  if (p.delay.on && p.delay.feedback > 0) {
    const dt = (60 / bpm) * DIVS[p.delay.div][1];
    t = Math.max(t, Math.min(8, dt * (Math.log(0.001) / Math.log(Math.min(0.99, Math.max(0.05, p.delay.feedback / 100))) + 1)));
  }
  if (p.reverb.on) t = Math.max(t, reverbSeconds(p.reverb.size));
  return t;
}
const anyOn = (p) => p.sat.on || p.lofi.on || p.delay.on || p.reverb.on;

const CrateFX = { DIVS, DEFAULTS, build, tailSeconds, anyOn, reverbSeconds, toneHz };
export default CrateFX;
