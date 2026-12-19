import type { PlayOpts, Target, Voice } from './types';
import { ROWS, attackSec, clamp, cutoffHz, decaySec, fadeSec, lfoHz, releaseSec, xfadeSec } from './config';
import { S } from './state';
import { revBuf } from './process';
import { stepDur } from './sequencer';
import { animate } from './ui/preview';

// ================================================================ voices
export function playBuf(ctx, buf, dest, when, gain = 1, offset = 0, dur?: number, rate = 1) {
  const n = ctx.createBufferSource();
  n.buffer = buf;
  if (rate !== 1) n.playbackRate.value = rate;
  let out = n;
  if (gain !== 1) {
    const g = ctx.createGain();
    g.gain.value = gain;
    n.connect(g); out = g;
  }
  out.connect(dest);
  if (dur != null) n.start(when, offset, dur); else n.start(when, offset);
  return n;
}
export const padBounds = () => [0, ...S.markers, 1];
export function padRegion(i) {
  const b = padBounds();
  if (i >= b.length - 1) return null;
  let a = b[i], z = b[i + 1];
  if (S.reverse) [a, z] = [1 - z, 1 - a];
  return [a, z];
}
export function levelValue(param, k) {
  if (param === 'tune') return k;
  if (param === 'vol') return (k + 1) / 16;
  if (param === 'cutoff') return Math.round(10 + k * 6);
  return Math.round(6 + k * 6.27); // decay
}
export function effParams(i, lvl) {
  const P = { ...S.padParams[i] };
  if (lvl) {
    if (lvl.rel) {
      if (lvl.p === 'tune') P.tune = clamp(P.tune + lvl.x, -36, 36);
      else if (lvl.p === 'cutoff') P.cutoff = clamp(P.cutoff + lvl.x, 0, 100);
      else if (lvl.p === 'decay') P.decay = clamp(P.decay + lvl.x, 0, 100);
      else if (lvl.p === 'attack') P.attack = clamp(P.attack + lvl.x, 0, 100);
    } else {
      if (lvl.p === 'tune') P.tune += lvl.x;
      else if (lvl.p === 'vol') P.vol *= lvl.x;
      else if (lvl.p === 'cutoff') P.cutoff = lvl.x;
      else if (lvl.p === 'decay') P.decay = lvl.x;
    }
  }
  return P;
}
// Equal-power crossfaded seamless loop buffer (cached per AudioContext + buffer + slice + xfade)
const xfadeCache = new WeakMap<BaseAudioContext, Map<string, AudioBuffer>>();
function getLoopXfadeBuf(ctx: BaseAudioContext, buf: AudioBuffer, offSec: number, segSec: number, xfSec: number): AudioBuffer | null {
  const sr = buf.sampleRate;
  const start = Math.max(0, Math.round(offSec * sr));
  const segLen = Math.min(buf.length - start, Math.round(segSec * sr));
  const xf = Math.min(Math.round(xfSec * sr), Math.floor(segLen * 0.45));
  if (xf < 16 || segLen - xf < 64) return null;
  let m = xfadeCache.get(ctx);
  if (!m) { m = new Map(); xfadeCache.set(ctx, m); }
  const key = `${buf.length}:${start}:${segLen}:${xf}:${S.procVer}:${buf === S.procRev ? 1 : 0}`;
  const hit = m.get(key);
  if (hit) return hit;
  const loopLen = segLen - xf;
  const out = ctx.createBuffer(buf.numberOfChannels, loopLen, sr);
  for (let c = 0; c < buf.numberOfChannels; c++) {
    const src = buf.getChannelData(c);
    const dst = out.getChannelData(c);
    dst.set(src.subarray(start, start + loopLen));
    for (let j = 0; j < xf; j++) {
      const ang = (j / xf) * Math.PI * 0.5;
      dst[j] = src[start + j] * Math.sin(ang) + src[start + loopLen + j] * Math.cos(ang);
    }
  }
  if (m.size > 32) m.clear();
  m.set(key, out);
  return out;
}
// a chop voice with the pad's own tune / filter / envelope / LFO / pan / mode / choke
export function playPad(tgt: Target, i: number, when: number, o: PlayOpts = {}): Voice | null {
  const reg = padRegion(i);
  if (!S.procBuf || !reg) return null;
  const P = effParams(i, o.lvl);
  const ctx = tgt.ctx;
  const buf = P.reverse ? revBuf() : S.procBuf;
  let [a, z] = reg;
  if (P.reverse) [a, z] = [1 - z, 1 - a];
  const rate = Math.pow(2, P.tune / 12);
  const off = a * buf.duration;
  const segBuf = Math.max(0.005, (z - a) * buf.duration);
  const natural = segBuf / rate;
  const atk = attackSec(P.attack), rel = releaseSec(P.release);
  const xfBuf = P.mode === 'loop' && P.loopXfade > 0 ? getLoopXfadeBuf(ctx, buf, off, segBuf, xfadeSec(P.loopXfade)) : null;
  if (!o.noLayer) when = Math.max(when, ctx.currentTime);
  if (P.choke) {
    (tgt.v.choke[P.choke] || []).forEach((v) => v.kill(when));
    tgt.v.choke[P.choke] = [];
  }
  const src = ctx.createBufferSource();
  src.buffer = xfBuf || buf;
  src.playbackRate.value = rate;
  if (tgt === S.live && S.midi.pitchBend) src.detune.value = S.midi.pitchBend * 200;
  const needFilt = P.cutoff < 100 || P.reso > 0 || P.fenv !== 0 || P.lfoAmt > 0;
  let filt: BiquadFilterNode | null = null;
  let lfo: OscillatorNode | null = null;
  if (needFilt) {
    filt = ctx.createBiquadFilter();
    filt.type = 'lowpass';
    filt.frequency.value = cutoffHz(P.cutoff);
    filt.Q.value = 0.7 + Math.pow(P.reso / 100, 1.5) * 18;
    if (P.fenv) { filt.detune.setValueAtTime(P.fenv * 48, when); filt.detune.setTargetAtTime(0, when + atk + 0.005, 0.12); }
    if (P.lfoAmt > 0) {
      lfo = ctx.createOscillator();
      lfo.frequency.value = lfoHz(P.lfoRate);
      const lg = ctx.createGain();
      lg.gain.value = P.lfoAmt * 24;
      lfo.connect(lg); lg.connect(filt.detune);
      lfo.start(when);
    }
  }
  const amp = ctx.createGain();
  amp.gain.value = 0;
  let node: AudioNode = src;
  if (filt) { node.connect(filt); node = filt; }
  node.connect(amp);
  if (P.pan !== 0) {
    const pan = ctx.createStereoPanner();
    pan.pan.value = P.pan / 100;
    amp.connect(pan); pan.connect(tgt.sampleBus);
  } else {
    amp.connect(tgt.sampleBus);
  }
  const dur = P.mode === 'loop'
    ? (o.len != null ? o.len : o.live ? null : stepDur() * 4)
    : (P.mode === 'gate' ? (o.len != null ? Math.min(o.len, natural) : o.live ? null : natural) : natural);
  const fo = dur != null && P.mode === 'oneshot' ? Math.max(0.006, Math.min(dur * 0.9, fadeSec(P.fadeOut))) : 0;
  const minAtk = atk > 0 ? Math.max(0.002, atk) : 0.0005;
  const atkEff = dur != null && P.mode === 'oneshot' ? Math.min(minAtk, Math.max(0.0005, dur - fo)) : minAtk;
  const peak = (o.vel == null ? 1 : o.vel) * (P.vol / 100);
  amp.gain.setValueAtTime(0, when);
  amp.gain.linearRampToValueAtTime(peak, when + atkEff);
  if (P.decay < 100) amp.gain.setTargetAtTime(0, when + atkEff, decaySec(P.decay) / 3);
  if (P.mode === 'loop') {
    src.loop = true;
    if (xfBuf) { src.loopStart = 0; src.loopEnd = xfBuf.duration; src.start(when, 0); }
    else { src.loopStart = off; src.loopEnd = off + segBuf; src.start(when, off); }
  } else {
    src.start(when, off, segBuf);
  }
  // Simultaneous play (MPC pad layering): optionally trigger a second pad at the exact same moment
  const layerIdx = !o.noLayer && P.layer > 0 ? P.layer - 1 : -1;
  const partner = layerIdx >= 0 && layerIdx !== i && padRegion(layerIdx)
    ? playPad(tgt, layerIdx, when, { ...o, noLayer: true })
    : null;
  const voice: Voice = {
    done: false,
    setDetune(cents: number, t: number) {
      if (partner?.setDetune) partner.setDetune(cents, t);
      if (voice.done) return;
      try { src.detune.setTargetAtTime(cents, Math.max(t, when), 0.008); } catch (e) { /* noop */ }
    },
    release(t) {
      if (partner) partner.release(t);
      if (P.mode === 'oneshot' || voice.done) return;
      voice.done = true;
      const rt = Math.max(t, when);
      try { amp.gain.cancelAndHoldAtTime(rt); } catch (e) { amp.gain.cancelScheduledValues(rt); }
      amp.gain.setTargetAtTime(0, rt, Math.max(0.002, rel / 4));
      const end = rt + rel * 1.5 + 0.06;
      try { src.stop(end); } catch (e) { /* noop */ }
      if (lfo) try { lfo.stop(end); } catch (e) { /* noop */ }
    },
    kill(t) {
      if (partner) partner.kill(t);
      if (voice.done && voice.endAt <= t) return;
      voice.done = true;
      if (t <= when) {
        amp.gain.cancelScheduledValues(when);
        amp.gain.setValueAtTime(0, when);
        try { src.stop(when + 0.002); } catch (e) { /* noop */ }
        if (lfo) try { lfo.stop(when + 0.002); } catch (e) { /* noop */ }
        return;
      }
      const kt = Math.max(t, when);
      try { amp.gain.cancelAndHoldAtTime(kt); } catch (e) { amp.gain.cancelScheduledValues(kt); }
      amp.gain.setTargetAtTime(0, kt, 0.003);
      try { src.stop(kt + 0.03); } catch (e) { /* noop */ }
      if (lfo) try { lfo.stop(kt + 0.03); } catch (e) { /* noop */ }
    },
  };
  if (dur != null) {
    const endT = when + dur;
    voice.endAt = endT + rel * 1.5;
    if (P.mode === 'oneshot') amp.gain.setTargetAtTime(0, Math.max(when + atkEff, endT - fo), fo / 4);
    else { amp.gain.setTargetAtTime(0, endT, Math.max(0.002, rel / 4)); try { src.stop(endT + rel * 1.5 + 0.06); } catch (e) { /* noop */ } }
    if (lfo) lfo.stop(endT + rel * 1.5 + 0.06);
  } else {
    voice.endAt = Infinity;
    try { src.stop(when + 30); } catch (e) { /* safety */ }
    if (lfo) lfo.stop(when + 30);
  }
  const grp = P.choke || 0;
  if (!tgt.v.choke[grp]) tgt.v.choke[grp] = [];
  else if (grp === 0) tgt.v.choke[0] = tgt.v.choke[0].filter((v) => !v.done && v.endAt > when);
  tgt.v.choke[grp].push(voice);
  if (tgt === S.live) { S.playhead = { t0: when, from: a, to: z, rate, rev: P.reverse, buf, loop: P.mode === 'loop' && dur == null }; animate(); }
  return voice;
}
export function playDrum(tgt, ri, when, vel = 1, tune = 0) {
  const buf = S.kitBuffers[ri];
  if (!buf) return null;
  const t = Math.max(when, tgt.ctx.currentTime);
  if (ROWS[ri] === 'hat' && tgt.v.open) { try { tgt.v.open.stop(t); } catch (e) { /* noop */ } tgt.v.open = null; }
  const rate = tune ? Math.pow(2, tune / 12) : 1;
  const n = playBuf(tgt.ctx, buf, tgt.drumBus, t, vel, 0, undefined, rate);
  if (ROWS[ri] === 'open') tgt.v.open = n;
  return n;
}
export function duck(tgt, when) {
  const sc = S.fx.side;
  if (!sc.on || !tgt.duck) return;
  when = Math.max(when, tgt.ctx.currentTime);
  const d = sc.depth / 100;
  const rel = 0.04 + (sc.release / 100) * 0.56;
  ['sample', 'keys'].forEach((b) => {
    if (!sc[b]) return;
    const p = tgt.duck[b];
    p.setTargetAtTime(1 - d, when, 0.004);
    p.setTargetAtTime(1, when + 0.035, rel / 3);
  });
}
export function click(when: number, accent = false) {
  const vol = S.clickVol == null ? 1 : S.clickVol;
  if (vol <= 0.001) return;
  const o = S.ctx.createOscillator();
  o.type = 'triangle';
  o.frequency.setValueAtTime(accent ? 1650 : 1100, when);
  o.frequency.exponentialRampToValueAtTime(accent ? 1200 : 820, when + 0.025);
  const g = S.ctx.createGain();
  const pk = Math.min(1.2, (accent ? 0.78 : 0.5) * vol);
  g.gain.setValueAtTime(0.0001, when);
  g.gain.linearRampToValueAtTime(pk, when + 0.001);
  g.gain.setTargetAtTime(0.0001, when + 0.003, 0.016);
  o.connect(g); g.connect(S.ctx.destination);
  o.start(when); o.stop(when + 0.09);
}
