import type { PlayOpts, Target, Voice } from './types';
import { ROWS, attackSec, cutoffHz, decaySec, fadeSec, lfoHz, releaseSec } from './config';
import { S } from './state';
import { revBuf } from './process';
import { stepDur } from './sequencer';
import { animate } from './ui/preview';

// ================================================================ voices
export function playBuf(ctx, buf, dest, when, gain = 1, offset = 0, dur?: number) {
  const n = ctx.createBufferSource();
  n.buffer = buf;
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
    if (lvl.p === 'tune') P.tune += lvl.x;
    else if (lvl.p === 'vol') P.vol *= lvl.x;
    else if (lvl.p === 'cutoff') P.cutoff = lvl.x;
    else if (lvl.p === 'decay') P.decay = lvl.x;
  }
  return P;
}
// a chop voice with the pad's own tune / filter / envelope / LFO / pan / mode / choke
export function playPad(tgt: Target, i: number, when: number, o: PlayOpts = {}): Voice | null {
  const reg = padRegion(i);
  if (!S.procBuf || !reg) return null;
  const P = effParams(i, o.lvl);
  const ctx = tgt.ctx;
  when = Math.max(when, ctx.currentTime);
  const buf = P.reverse ? revBuf() : S.procBuf;
  let [a, z] = reg;
  if (P.reverse) [a, z] = [1 - z, 1 - a];
  const rate = Math.pow(2, P.tune / 12);
  const off = a * buf.duration;
  const segBuf = Math.max(0.005, (z - a) * buf.duration);
  const natural = segBuf / rate;
  if (P.choke) {
    (tgt.v.choke[P.choke] || []).forEach((v) => v.kill(when));
    tgt.v.choke[P.choke] = [];
  }
  const atk = attackSec(P.attack), rel = releaseSec(P.release);
  const src = ctx.createBufferSource();
  src.buffer = buf;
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
    src.loop = true; src.loopStart = off; src.loopEnd = off + segBuf;
    src.start(when, off);
  } else {
    src.start(when, off, segBuf);
  }
  const voice: Voice = {
    done: false,
    setDetune(cents: number, t: number) {
      if (voice.done) return;
      try { src.detune.setTargetAtTime(cents, Math.max(t, when), 0.008); } catch (e) { /* noop */ }
    },
    release(t) {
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
export function playDrum(tgt, ri, when, vel = 1) {
  const buf = S.kitBuffers[ri];
  if (!buf) return null;
  const t = Math.max(when, tgt.ctx.currentTime);
  if (ROWS[ri] === 'hat' && tgt.v.open) { try { tgt.v.open.stop(t); } catch (e) { /* noop */ } tgt.v.open = null; }
  const n = playBuf(tgt.ctx, buf, tgt.drumBus, t, vel);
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
  const o = S.ctx.createOscillator();
  o.frequency.value = accent ? 1760 : 1180;
  const g = S.ctx.createGain();
  g.gain.setValueAtTime(0.0001, when);
  g.gain.linearRampToValueAtTime(accent ? 0.3 : 0.18, when + 0.002);
  g.gain.setTargetAtTime(0, when + 0.004, 0.012);
  o.connect(g); g.connect(S.ctx.destination);
  o.start(when); o.stop(when + 0.08);
}
