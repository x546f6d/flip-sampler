import type { StepOpts, Target } from './types';
import { DR, KEYS, MAXSTEPS, NR_OPTS, PATS, ROWS, TRACKS, hash01 } from './config';
import { S } from './state';
import { resumeAudio, updateNoise } from './engine';
import { cancelClicks, click, duck, playBuf, playDrum, playPad } from './voices';
import { eraseStep, recordHit, setErasing, triggerHit, withNv } from './live';
import { stopStemPreview } from './stems';
import { stopCratePreview } from './crate';
import { keysSound } from './keys';
import { $ } from './ui/panel';
import { flashPad } from './ui/pads';
import { renderPatButtons, showPosition } from './ui/grid';
import { updateTransport } from './ui/updaters';
import { animate, stopPreview } from './ui/preview';
import { syncPadRecClick } from './padrec';

// ================================================================ sequencer
export const stepDur = () => 60 / S.bpm / 4;
export const patSteps = (p) => p.bars * 16;
export const songOn = () => S.song.on && S.song.chain.length > 0;
// which pattern + local step plays at global step `gpos`
export function locate(gpos: number, live = false) {
  if (songOn()) {
    const ch = S.song.chain;
    const lens = ch.map((l) => patSteps(S.patterns[l]));
    const total = lens.reduce((a, b) => a + b, 0);
    let p = ((gpos % total) + total) % total;
    for (let i = 0; i < ch.length; i++) {
      if (p < lens[i]) return { pat: S.patterns[ch[i]], letter: ch[i], local: p, idx: i };
      p -= lens[i];
    }
  }
  const letter = live ? S.playLetter : S.cur;
  const pat = S.patterns[letter];
  const start = live ? S.patStart : 0;
  return { pat, letter, local: ((gpos - start) % patSteps(pat) + patSteps(pat)) % patSteps(pat), idx: -1 };
}
// recorded events, indexed by step (cached per pattern edit)
const evIndex = new WeakMap();
export function eventsAt(pat, step) {
  let c = evIndex.get(pat);
  if (!c || c.n !== pat.events.length || c.ver !== pat._ver) {
    const by = {};
    pat.events.forEach((e) => { const s = Math.floor(e.t + 1e-6); (by[s] = by[s] || []).push(e); });
    c = { n: pat.events.length, ver: pat._ver, by };
    evIndex.set(pat, c);
  }
  return c.by[step] || [];
}
export const touchPat = (pat) => { pat._ver = (pat._ver || 0) + 1; };

// ---- step lanes: per track, per step velocity / chance / roll (ratchet) / nudge. Stored only once edited.
export const LANE_DEF = { vel: 100, prob: 100, roll: 1, nudge: 0 };
export const LANE_RANGE = { vel: [1, 100], prob: [0, 100], roll: [1, 4], nudge: [-50, 50] };
export function laneOf(pat, r: string, name: string, step: number): number {
  const a = pat.lanes && pat.lanes[r] && pat.lanes[r][name];
  return a && a[step] != null ? a[step] : LANE_DEF[name];
}
export function setLane(pat, r: string, name: string, step: number, v: number) {
  if (!pat.lanes) pat.lanes = {};
  const l = (pat.lanes[r] = pat.lanes[r] || {});
  if (!l[name]) l[name] = new Array(MAXSTEPS).fill(LANE_DEF[name]);
  l[name][step] = v;
  touchPat(pat);
}
/** how a programmed step plays: [time offsets in steps, velocity of each hit], or null when chance skips it.
 *  Chance is decided by the step's place in the song, so a live pass and an export of it sound the same. */
export function stepHits(pat, r: string, ri: number, local: number, gpos: number, base: number): [number, number][] | null {
  const prob = laneOf(pat, r, 'prob', local);
  if (prob < 100 && hash01(gpos * 7919 + ri * 131 + 17) * 100 >= prob) return null;
  const vel = base * (laneOf(pat, r, 'vel', local) / 100);
  const n = laneOf(pat, r, 'roll', local);
  const nudge = laneOf(pat, r, 'nudge', local) / 100;
  return Array.from({ length: n }, (_, k): [number, number] => [nudge + k / n, vel * (1 - k * 0.12)]);
}

/** swing / groove for a step, in steps: per-track swing wins, then the sample's groove, then global swing */
export function swingOffset(pat, key: string, posF: number): number {
  const r = Math.round(posF);
  if (Math.abs(posF - r) > 1e-6) return 0;
  if (pat.swing[key] != null) return r % 2 ? ((pat.swing[key] - 50) / 25) * 0.5 : 0;
  if (S.grooveOn && S.groove) return S.groove[((r % 16) + 16) % 16] || 0;
  return r % 2 ? ((S.swing - 50) / 25) * 0.5 : 0;
}

export const ALL: StepOpts = { drums: true, chops: true, loop: true, keys: true, mutes: true };
export const audible = (tr) => (TRACKS.some((t) => S.solo[t]) ? !!S.solo[tr] : !S.mute[tr]);
export function startLoop(tgt, when, offset = 0) {
  if (tgt.v.loop) { try { tgt.v.loop.stop(when); } catch (e) { /* noop */ } }
  const n = playBuf(tgt.ctx, S.procBuf, tgt.sampleBus, when, 1, offset);
  tgt.v.loop = n;
  n.onended = () => { if (tgt.v.loop === n) tgt.v.loop = null; };
}
const activeKeyVoices = new Set<(t: number) => void>();
export function scheduleStep(tgt: Target, gpos: number, t: number, opts: StepOpts = ALL) {
  const live = tgt === S.live;
  const L = locate(gpos, live);
  const pat = L.pat, local = L.local;
  const bar = Math.floor(gpos / 16);
  const sd = stepDur();
  const swOf = (key, posF) => swingOffset(pat, key, posF) * sd;
  const hum = (k) => (S.humanize ? (hash01(gpos * 13 + k) * 2 - 1) * (S.humanize / 1000) : 0);
  const ok = (tr) => !opts.mutes || audible(tr);
  const drumOK = (ri) => opts.drums && (opts.drumRow == null || opts.drumRow === ri) && ok(ROWS[ri]);
  // Real-time MPC Hold Erase: wipe matching programmed & recorded hits as the playhead passes
  if (live && S.playing && S.held.size) {
    S.held.forEach((h) => { if (h.erase) eraseStep(pat, local, h); });
  }
  if (!opts.repeatOnly) {
    // programmed drum steps
    ROWS.forEach((r, ri) => {
      const v = pat.rows[r][local];
      if (!v) return;
      const hits = stepHits(pat, r, ri, local, gpos, v === 2 ? 1 : 0.42);
      if (!hits) return;
      const when = t + swOf(r, local) + hum(ri);
      hits.forEach(([dt, vel], k) => {
        if (ri === 0 && k === 0 && ok(r)) duck(tgt, Math.max(when + dt * sd, tgt.ctx.currentTime));
        if (drumOK(ri)) playDrum(tgt, ri, Math.max(when + dt * sd, 0), vel);
      });
    });
    // programmed chop steps
    const c = pat.chops[local];
    if (c && opts.chops && ok('chops')) {
      const hits = stepHits(pat, 'chops', ROWS.length, local, gpos, 1);
      if (hits) hits.forEach(([dt, vel]) => playPad(tgt, c - 1, Math.max(t + swOf('chops', local) + dt * sd, 0), { vel, len: hits.length > 1 ? sd / hits.length : null }));
    }
    // recorded events (live recording / note repeat)
    for (const e of eventsAt(pat, local)) {
      if (live && e.recAt != null && Math.abs(gpos - local + e.t - e.recAt) < 1.5) continue; // just recorded this pass
      const key = e.k === 'drum' ? ROWS[e.i] : 'chops';
      const when = t + (e.t - local) * sd + swOf(key, e.t);
      if (e.k === 'drum') {
        if (e.i === 0 && ok(ROWS[0])) duck(tgt, when);
        const tune = e.lvl && e.lvl.p === 'tune' ? e.lvl.x : 0;
        if (drumOK(e.i)) playDrum(tgt, e.i, when + hum(20 + e.i), e.v, tune);
      } else if (opts.chops && ok('chops')) {
        playPad(tgt, e.i, when, { vel: e.v, len: e.len != null ? e.len * sd : null, lvl: e.lvl });
      }
    }
    // sample loop under the beat
    if (opts.loop && ok('loop') && S.loopSample && S.procBuf && gpos % 16 === 0 && bar % S.loopBars === 0) startLoop(tgt, t);
    // generated keys
    const R = S.keys.result;
    if (opts.keys && R && ok('keys')) {
      const evs = R.byStep[(bar % R.bars) * 16 + (gpos % 16)];
      if (evs) {
        const sw = gpos % 2 ? ((S.swing - 50) / 25) * 0.5 * sd : 0;
        for (const e of evs) {
          if (!S.keys.layers[e.part]) continue;
          const when = Math.max(tgt.ctx.currentTime, t + sw + e.frac * sd + (e.off || 0) + hum(40) * 0.5);
          const stopK = KEYS.voice(tgt.ctx, tgt.keysBus, keysSound(e.part), e.m, when, e.d * 4 * sd, e.v, S.keys.tune);
          if (live && stopK) {
            activeKeyVoices.add(stopK);
            setTimeout(() => activeKeyVoices.delete(stopK), Math.max(100, (when - tgt.ctx.currentTime + e.d * 4 * sd + 2.2) * 1000));
          }
        }
      }
    }
    if (live && S.click && S.playing && gpos % (S.clickRate || 4) === 0) click(t, gpos % 16 === 0);
  }
  // note repeat: retrigger held pads on the grid
  if (live && S.nr.on && S.held.size) {
    const rate = NR_OPTS[S.nr.rate][1];
    for (let n = Math.ceil(gpos / rate - 1e-9); n * rate < gpos + 1 - 1e-9; n++) {
      const p = n * rate;
      const rp = Math.round(p);
      const sw = Math.abs(p - rp) < 1e-6 && rp % 2 ? ((S.swing - 50) / 25) * 0.5 * sd : 0;
      const when = t + (p - gpos) * sd + sw;
      S.held.forEach((h) => {
        if (h.perf || h.erase) return;
        const hit = withNv({ ...h, lvl: h.lvl && !h.lvl.rel ? h.lvl : undefined });
        triggerHit(S.live, hit, when, false, rate * sd * 0.95);
        if (S.rec.armed && S.playing) recordHit(hit, p, rate * 0.95);
        setTimeout(() => flashPad(h.pad), Math.max(0, (when - S.ctx.currentTime) * 1000));
      });
    }
  }
  return L;
}

let playGen = 0;
let starting = false;
function startClock(freeRun = false) {
  clearInterval(S.timer);
  const gen = ++playGen;
  S.pos = 0;
  const t0 = S.ctx.currentTime + 0.06;
  let startAt = t0;
  if (!freeRun && S.countIn && S.rec.armed) {
    const beatSec = stepDur() * 4;
    for (let b = 0; b < 4; b++) {
      const bt = t0 + b * beatSec;
      click(bt, b === 0);
      setTimeout(() => {
        if (gen !== playGen || !S.playing) return;
        const pos = $('.t-pos'), lcd = $('.lcd-pos');
        if (pos) pos.textContent = `CNT ${b + 1}`;
        if (lcd) lcd.textContent = `COUNT-IN ${b + 1}/4`;
      }, Math.max(0, (bt - S.ctx.currentTime) * 1000));
    }
    startAt = t0 + 4 * beatSec;
  }
  S.nextTime = startAt;
  S.anchor = { time: startAt, pos: 0 };
  if (!freeRun) {
    S.playLetter = S.cur; S.patStart = 0; S.queued = null;
    PATS.forEach((p) => S.patterns[p].events.forEach((e) => { delete e.recAt; }));
  }
  const tick = () => {
    const now = S.ctx.currentTime;
    if (now - S.nextTime > 0.25) {
      const skip = Math.max(1, Math.floor((now - S.nextTime) / stepDur()));
      S.pos += skip;
      S.nextTime = now + 0.04;
    }
    while (S.nextTime < S.ctx.currentTime + 0.12) {
      if (S.playing && !songOn() && S.queued) {
        const L0 = locate(S.pos, true);
        if (L0.local === 0) { S.playLetter = S.queued; S.patStart = S.pos; S.queued = null; renderPatButtons(); }
      }
      S.anchor = { time: S.nextTime, pos: S.pos };
      const L = scheduleStep(S.live, S.pos, S.nextTime, S.playing ? ALL : { repeatOnly: true });
      if (S.playing && S.view === 'open') {
        const g = S.pos;
        setTimeout(() => gen === playGen && S.playing && showPosition(L, g), Math.max(0, (S.nextTime - S.ctx.currentTime) * 1000));
      }
      S.nextTime += stepDur();
      S.pos++;
    }
  };
  tick();
  S.timer = setInterval(tick, 25);
}
export async function toggleBeat() {
  if (starting) return;
  starting = true;
  try {
    await resumeAudio();
    if (S.playing) { stopBeat(); return; }
    if (!S.kitBuffers.length) S.kitBuffers = await DR.loadKit(S.ctx, S.kitId === 'custom' ? 'boombap' : S.kitId);
    stopPreview(); stopStemPreview();
    S.freeRun = false;
    S.playing = true;
    syncPadRecClick();
    if (S.rec.armed) S.rec.take++;
    startClock(false);
    updateTransport(); updateNoise();
    animate();
  } finally {
    starting = false;
  }
}
export function stopBeat() {
  playGen++;
  S.playing = false;
  setErasing(false);
  clearInterval(S.timer);
  cancelClicks();
  stopCratePreview();
  const now = S.ctx.currentTime;
  ['loop', 'open'].forEach((k) => { if (S.live.v[k]) { try { S.live.v[k].stop(now + 0.01); } catch (e) { /* noop */ } S.live.v[k] = null; } });
  activeKeyVoices.forEach((stopK) => stopK(now));
  activeKeyVoices.clear();
  Object.values(S.live.v.choke).forEach((list) => list.forEach((v) => v.kill(now)));
  S.live.v.choke = {};
  showPosition(null, -1);
  updateTransport(); updateNoise();
  syncPadRecClick();
  if ([...S.held.values()].some((h) => !h.perf) && S.nr.on) startFreeRun();
}
export function startFreeRun() { if (S.playing || S.freeRun) return; S.freeRun = true; startClock(true); }
export function stopFreeRun() { if (!S.freeRun) return; S.freeRun = false; if (!S.playing) clearInterval(S.timer); }
export const posNow = () => S.anchor.pos + (S.ctx.currentTime - S.anchor.time) / stepDur();
