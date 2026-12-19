import { DR, MAXSTEPS, ROWS, clamp } from './config';
import { S, curPat } from './state';
import { updateFx } from './engine';
import { process } from './process';
import { posNow, touchPat } from './sequencer';
import { changed } from './projects';
import { renderPads } from './ui/pads';
import { renderGrid, renderGridLabels, renderKitChips, renderPatButtons } from './ui/grid';
import { syncKeysControls } from './ui/keys';
import { syncBeatControls, syncSampleControls, toast } from './ui/updaters';

// ================================================================ drums
export async function loadKit(id, { keepPattern = false, quiet = false } = {}) {
  if (!S.ctx) { S.kitId = id; return; }
  if (id === 'custom') return;
  S.kitId = id;
  S.labels = DR.KITS[id].labels.slice();
  renderKitChips(); renderGridLabels(); syncKeysControls(); renderPads();
  const bufs = await DR.loadKit(S.ctx, id);
  if (S.kitId !== id) return;
  S.kitBuffers = bufs;
  S.kitVer++;
  if (!keepPattern && !S.patternEdited) applyGroove(id, false);
  renderPads();
  if (!quiet) changed();
}
export function applyGroove(id, announce = true) {
  const kit = DR.KITS[id] || DR.KITS.boombap;
  const g = DR.parseGroove(kit.groove);
  const pat = curPat();
  ROWS.forEach((r) => { pat.rows[r] = g[r].concat(new Array(MAXSTEPS - 16).fill(0)); if (pat.lanes) delete pat.lanes[r]; });
  for (let s = 16; s < pat.bars * 16; s++) ROWS.forEach((r) => (pat.rows[r][s] = pat.rows[r][s % 16]));
  S.bpm = kit.bpm; S.swing = kit.swing; S.humanize = kit.humanize;
  S.patternEdited = false;
  touchPat(pat);
  renderGrid(); syncBeatControls(); updateFx(); changed();
  if (announce) toast(`${kit.name} groove: ${kit.bpm} BPM, swing ${kit.swing}%.`);
}
export function setBars(n: number, force = false) {
  const pat = curPat();
  const old = pat.bars;
  if (n > old || force) {
    const from = force ? 1 : old;
    const empty = (a, b) => ROWS.every((r) => pat.rows[r].slice(a, b).every((v) => !v)) && pat.chops.slice(a, b).every((v) => !v) && !pat.events.some((e) => e.t >= a && e.t < b);
    if (force || empty(old * 16, n * 16)) {
      for (let s = from * 16; s < n * 16; s++) {
        ROWS.forEach((r) => (pat.rows[r][s] = pat.rows[r][s % (from * 16)]));
        pat.chops[s] = pat.chops[s % (from * 16)];
        Object.values(pat.lanes || {}).forEach((l: any) => Object.values(l).forEach((a: number[]) => (a[s] = a[s % (from * 16)])));
      }
      if (!force) {
        const add = [];
        const base = pat.events.filter((e) => e.t < old * 16);
        for (let k = 1; k < n / old; k++) base.forEach((e) => add.push({ ...e, t: e.t + k * old * 16, recAt: undefined }));
        pat.events.push(...add);
      }
    }
  }
  pat.bars = n;
  S.gridPage = Math.min(S.gridPage, n - 1);
  touchPat(pat);
  renderPatButtons(); renderGrid(); changed();
}

export function fitSampleToBpm() {
  if (!S.src) return toast('Sample something first.');
  const D = ((S.sel[1] - S.sel[0]) * S.src[0].length) / S.sr;
  let best = null;
  for (const b of [1, 2, 4, 8]) {
    const T = (b * 4 * 60) / S.bpm;
    const ratio = D / T;
    const score = Math.abs(Math.log(ratio));
    if (!best || score < best.score) best = { b, ratio, score };
  }
  S.speed = Math.round(clamp(best.ratio * 100, 50, 200) * 10) / 10;
  if (S.link) S.pitch = Math.round(12 * Math.log2(S.speed / 100) * 10) / 10;
  S.loopBars = best.b; S.loopSample = true;
  syncSampleControls(); syncBeatControls(); process(); changed();
  toast(`Sample = ${best.b} bar${best.b > 1 ? 's' : ''} at ${S.bpm} BPM (speed ${S.speed}%${S.link ? ', pitch follows' : ', pitch kept'}).`);
}
export function bpmFromSample() {
  if (!S.procBuf) return toast('Sample something first.');
  const D = S.procBuf.duration;
  let best = null;
  for (const b of [1, 2, 4, 8]) {
    const bpm = (b * 240) / D;
    if (bpm < 60 || bpm > 180) continue;
    const score = Math.abs(bpm - 92);
    if (!best || score < best.score) best = { b, bpm, score };
  }
  if (!best) return toast('No sensible tempo found. Trim the sample to a clean loop first.');
  setBpm(best.bpm);
  S.loopBars = best.b; S.loopSample = true;
  syncBeatControls();
  changed();
  toast(`BPM set to ${S.bpm}, so your loop = ${best.b} bar${best.b > 1 ? 's' : ''}.`);
}
export function setBpm(v, quiet = false) {
  const old = S.bpm;
  const next = clamp(Math.round(v * 10) / 10 || 90, 50, 200);
  if ((S.playing || S.freeRun) && S.ctx) S.anchor = { time: S.ctx.currentTime, pos: posNow() }; // future steps use the new tempo
  S.bpm = next;
  if (old !== S.bpm) { syncBeatControls(); updateFx(); if (!quiet) changed(); }
}
export function tapTempo() {
  const now = performance.now();
  if (S.taps.length && now - S.taps[S.taps.length - 1] > 2000) S.taps = [];
  S.taps.push(now);
  S.taps = S.taps.slice(-5);
  if (S.taps.length >= 2) {
    const iv = [];
    for (let i = 1; i < S.taps.length; i++) iv.push(S.taps[i] - S.taps[i - 1]);
    setBpm(60000 / (iv.reduce((a, b) => a + b, 0) / iv.length));
    toast(`TAP: ${S.bpm} BPM`);
  }
}
