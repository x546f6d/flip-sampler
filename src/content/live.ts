import type { Hit, Level, SeqEvent, Target, Voice } from './types';
import { PERF, Q_OPTS, ROWS, TRACKS } from './config';
import { S } from './state';
import { initAudio, resumeAudio, updateNoise } from './engine';
import { duck, effParams, levelValue, padRegion, playDrum, playPad } from './voices';
import { audible, locate, patSteps, posNow, startFreeRun, startLoop, stepDur, stopFreeRun, touchPat } from './sequencer';
import { changed } from './projects';
import { $, $$ } from './ui/panel';
import { flashPad, padEls, renderChopSelector } from './ui/pads';
import { renderPadPage } from './ui/knobs';
import { renderGrid, renderMutes } from './ui/grid';
import { renderPerfButtons } from './ui/perform';
import { animate } from './ui/preview';
import { updateTransport } from './ui/updaters';
import { drawWave } from './ui/wave';

// ================================================================ live pads, 16 levels, note repeat, recording
function buildHit(i: number, vel: number): Hit | null {
  if (S.bank === 'B') return i < ROWS.length && S.kitBuffers[i] ? { k: 'drum', i, pad: i, vel } : null;
  if (S.levels.on) return padRegion(S.editPad) ? { k: 'chop', i: S.editPad, pad: i, vel, lvl: { p: S.levels.param, x: levelValue(S.levels.param, i) } } : null;
  return padRegion(i) ? { k: 'chop', i, pad: i, vel } : null;
}
export function nvLevel(): Level | null {
  const { param, val } = S.nv;
  if (!param || param === 'off' || !val) return null;
  const x = param === 'tune' ? Math.round((val / 100) * 12) : Math.round((val / 100) * 60);
  return x ? { p: param, x, rel: true } : null;
}
export function withNv(h: Hit): Hit {
  if (h.lvl) return h;
  const nv = nvLevel();
  return nv ? { ...h, lvl: nv } : h;
}
export function setErasing(on: boolean) {
  if (S.erasing === on) return;
  S.erasing = on;
  const b = $('.hold-erase');
  if (b) b.classList.toggle('on', on);
  if (!on) {
    [...S.held.entries()].forEach(([k, h]) => { if (h.erase) padUp(k); });
  }
}
export function eraseStep(pat: any, local: number, h: Hit): boolean {
  let dirty = false;
  if (h.k === 'drum') {
    const r = ROWS[h.i];
    if (pat.rows[r][local]) { pat.rows[r][local] = 0; dirty = true; }
  } else if (pat.chops[local] === h.i + 1) {
    pat.chops[local] = 0;
    dirty = true;
  }
  const before = pat.events.length;
  pat.events = pat.events.filter((e) => !(e.k === h.k && e.i === h.i && Math.floor(e.t + 1e-6) === local));
  if (pat.events.length !== before) dirty = true;
  if (dirty) { touchPat(pat); renderGrid(); changed(); }
  return dirty;
}
export function triggerHit(tgt: Target, h: Hit, when: number, live = false, len?: number): Voice | null {
  if (h.k === 'drum') {
    if (h.i === 0) duck(tgt, when);
    const tune = h.lvl && h.lvl.p === 'tune' ? h.lvl.x : 0;
    return playDrum(tgt, h.i, when, h.vel, tune);
  }
  return playPad(tgt, h.i, when, { vel: h.vel, lvl: h.lvl, live, len: live ? undefined : len });
}
// gposF: global position (16ths); stored quantized inside the pattern that is playing there
export function recordHit(h: Hit, gposF: number, lenSteps?: number): SeqEvent {
  const base = Math.floor(gposF + 1e-9);
  const L = locate(base, true);
  const pat = L.pat;
  const n = patSteps(pat);
  const raw = L.local + (gposF - base);
  const q = Q_OPTS[S.rec.q][1];
  const qRaw = q ? Math.round(raw / q) * q : raw;
  let local = ((qRaw % n) + n) % n;
  if (local > n - 1e-6) local = 0;
  const e: SeqEvent = { t: +local.toFixed(4), k: h.k, i: h.i, v: +h.vel.toFixed(2), take: S.rec.take, recAt: base - L.local + qRaw };
  if (h.lvl) e.lvl = h.lvl;
  if (lenSteps != null) e.len = lenSteps;
  pat.events.push(e);
  touchPat(pat);
  renderGrid();
  changed();
  return e;
}
// pads pressed while the audio engine is waking up; a release in that time must not be lost
const waking = new Set();
export const isKeyActive = (key: string) => S.held.has(key) || waking.has(key);
export const releaseAllPads = () => { [...S.held.keys()].forEach(padUp); waking.clear(); };
async function wakeAndTrigger(i: number, vel: number, key: string, solo: boolean, chromaSemi?: number) {
  if (waking.has(key)) return;
  waking.add(key);
  await resumeAudio();
  const letGo = !waking.has(key);
  waking.delete(key);
  if (S.held.has(key)) return;
  if (letGo) { padDownNow(i, vel, key, solo, chromaSemi); padUp(key); return; }
  padDownNow(i, vel, key, solo, chromaSemi);
}
export function padDown(i: number, vel: number, key: string, solo = false) {
  if (!S.ctx) initAudio();
  const v = S.fullLevel ? 1 : vel;
  if (S.ctx.state !== 'running') { wakeAndTrigger(i, v, key, solo); return; }
  if (S.held.has(key)) return;
  padDownNow(i, v, key, solo);
}
export function padDownChromatic(midiNote: number, vel: number, key: string) {
  if (!S.ctx) initAudio();
  const v = S.fullLevel ? 1 : vel;
  const semi = Math.max(-36, Math.min(36, midiNote - 60));
  if (S.ctx.state !== 'running') { wakeAndTrigger(S.editPad, v, key, false, semi); return; }
  if (S.held.has(key)) return;
  padDownNow(S.editPad, v, key, false, semi);
}
function padDownNow(i: number, vel: number, key: string, solo: boolean, chromaSemi?: number) {
  if (chromaSemi == null && S.bank === 'C') return performDown(i, key, !!solo);
  const raw: Hit | null = chromaSemi != null
    ? (padRegion(i) ? { k: 'chop', i, pad: i, vel, lvl: { p: 'tune', x: chromaSemi } } : null)
    : buildHit(i, vel);
  if (!raw) return;
  if (S.erasing && S.playing && chromaSemi == null) {
    const eh: Hit = { ...raw, key, erase: true };
    S.held.set(key, eh);
    if (padEls[eh.pad]) padEls[eh.pad].classList.add('down');
    const gp = Math.floor(posNow() + 1e-6);
    if (gp >= 0) { const L = locate(gp, true); eraseStep(L.pat, L.local, eh); }
    return;
  }
  const h = chromaSemi == null ? withNv(raw) : raw;
  h.key = key;
  S.held.set(key, h);
  const hadPreview = !!S.preview;
  if (hadPreview) { try { S.preview.node.stop(); } catch (e) { /* noop */ } S.preview = null; }
  // Start audio FIRST with zero artificial lookahead or DOM work ahead of src.start()
  if (S.nr.on && chromaSemi == null) {
    h.repeat = true;
    if (!S.playing) startFreeRun();
  } else {
    h.voice = triggerHit(S.live, h, S.ctx.currentTime, true);
    if (S.rec.armed && S.playing && posNow() >= -0.05) h.ev = recordHit(h, Math.max(0, posNow()));
    flashPad(h.pad);
  }
  if (padEls[h.pad]) padEls[h.pad].classList.add('down');
  if (chromaSemi == null && h.k === 'chop' && !S.levels.on) selectPad(i);
  if (hadPreview) updateTransport();
  updateNoise();
  animate();
}
export function padUp(key) {
  const h = S.held.get(key);
  if (!h) { waking.delete(key); return; }
  S.held.delete(key);
  padEls[h.pad].classList.remove('down');
  if (h.perf) { performUp(h); if (![...S.held.values()].some((o) => !o.perf)) stopFreeRun(); return; }
  if (h.voice && h.voice.release) h.voice.release(S.ctx.currentTime);
  if (S.playhead && S.playhead.loop && !S.preview && ![...S.held.values()].some((o) => !o.perf && o.k === 'chop' && effParams(o.i, o.lvl).mode === 'loop')) {
    S.playhead = null;
    drawWave();
  }
  if (S.playing && h.ev && h.k === 'chop' && effParams(h.i, h.lvl).mode !== 'oneshot') {
    h.ev.len = +Math.max(0.25, posNow() - h.ev.recAt).toFixed(3);
    changed();
  }
  if (![...S.held.values()].some((o) => !o.perf)) stopFreeRun();
  updateNoise();
}
// ---- performance: track mutes, tape stop, stutter (pad bank C + PERFORM strip)
export const PERF_PADS = { 11: 'tape', 12: 's0', 13: 's1', 14: 's2', 15: 's3' };
export function toggleMute(tr, solo) {
  if (solo) S.solo[tr] = !S.solo[tr]; else S.mute[tr] = !S.mute[tr];
  liveMuteChanged(); renderMutes(); changed();
}
export function liveMuteChanged() {
  if (!S.ctx) return;
  const now = S.ctx.currentTime;
  if (!audible('loop') && S.live.v.loop) { try { S.live.v.loop.stop(now + 0.005); } catch (e) { /* noop */ } S.live.v.loop = null; }
  if (audible('loop') && S.playing && S.loopSample && S.procBuf && !S.live.v.loop) {
    const cyc = 16 * S.loopBars;
    const p = posNow();
    const off = (p - Math.floor(p / cyc) * cyc) * stepDur();
    if (off < S.procBuf.duration - 0.02) startLoop(S.live, now + 0.005, off);
  }
}
function performDown(i, key, solo) {
  if (i < TRACKS.length) { toggleMute(TRACKS[i], solo); flashPad(i); return; }
  const what = PERF_PADS[i];
  if (!what) return;
  S.held.set(key, { pad: i, perf: what });
  padEls[i].classList.add('down');
  perfAction(what, true);
}
function performUp(h) { perfAction(h.perf, false); }
const heldPerf = (what) => [...S.held.values()].some((h) => h.perf === what) || $$(`.hold.on[data-perf="${what}"]`).length > 0;
export function perfAction(what, down) {
  if (!S.perf) return;
  const now = S.ctx.currentTime;
  if (what === 'tape') { if (down) S.perf.tapeStop(now, 1.1); else if (!heldPerf('tape')) S.perf.tapeRelease(now); }
  else {
    const k = +what.slice(1);
    if (down) {
      let t0 = now + 0.005;
      if (S.playing) { const sd = stepDur(); const next = Math.ceil(posNow() - 1e-6); t0 = Math.max(t0, S.anchor.time + (next - S.anchor.pos) * sd); }
      S.perf.stutter(t0, (60 / S.bpm) * PERF.STUTTERS[k][1]);
      S.stutKey = what;
    } else if ((S.stutKey === what && !heldPerf(what)) || ![0, 1, 2, 3].some((j) => heldPerf('s' + j))) { S.perf.stutterRelease(now); S.stutKey = null; }
  }
  renderPerfButtons();
}
export function selectPad(i) {
  if (S.editPad === i) return;
  const prev = S.editPad;
  S.editPad = i;
  if (S.tab === 'pad') {
    renderPadPage();
    return;
  }
  if (padEls[prev]) padEls[prev].classList.remove('edit');
  if (padEls[i] && S.bank === 'A' && !S.levels.on) padEls[i].classList.add('edit');
  renderChopSelector();
}
