// Groove from the sample: listens to where the hits in the (tempo-synced) sample land against a
// straight 16th grid, and moves the drums / chops the same way, so they sit in the sample's pocket.
// Per 16th of the bar: how early (-) or late (+) the sample plays it, in steps.
import { DSP } from './config';
import { S } from './state';
import { stepDur } from './sequencer';
import { changed } from './projects';
import { $, $$ } from './ui/panel';
import { toast } from './ui/updaters';

export interface GrooveResult { offsets: number[]; hits: number; ok: boolean; why?: string }

export function analyzeGroove(): GrooveResult {
  const none = (why: string) => ({ offsets: new Array(16).fill(0), hits: 0, ok: false, why });
  if (!S.procBuf) return none('Sample something first.');
  const sd = stepDur();
  const barSec = sd * 16;
  const bars = S.procBuf.duration / barSec;
  // the sample has to be in time with the beat (FIT TO BPM or MATCH BPM) for its timing to mean anything
  if (Math.abs(bars - Math.round(bars)) > 0.04 * Math.max(1, Math.round(bars)) || Math.round(bars) < 1)
    return none('Put the sample in time first: FIT TO BPM or MATCH BPM.');
  const hits = DSP.onsets(DSP.getChannels(S.procBuf), S.sr);
  const sum = new Array(16).fill(0), w = new Array(16).fill(0);
  let used = 0;
  for (const h of hits) {
    const pos = h.t / sd;
    const k = Math.round(pos);
    const dev = pos - k;
    if (Math.abs(dev) > 0.42) continue;
    sum[k % 16] += dev * h.s; w[k % 16] += h.s; used++;
  }
  if (used < 4) return none('Not enough clear hits in the sample to read a groove.');
  const dev = sum.map((s, i) => (w[i] ? s / w[i] : null));
  // detection has a small fixed delay: measure everything against the quarter notes
  const cls = (i: number) => (i % 4 === 0 ? 0 : i % 2 === 0 ? 1 : 2);
  const mean = (c: number) => { const v = dev.filter((d, i) => d != null && cls(i) === c); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; };
  const ref = mean(0) ?? mean(1) ?? 0;
  const fill = [mean(0), mean(1), mean(2)].map((m) => (m == null ? ref : m));
  const offsets = dev.map((d, i) => Math.max(-0.4, Math.min(0.4, (d == null ? fill[cls(i)] : d) - ref)));
  return { offsets: offsets.map((o) => Math.round(o * 1000) / 1000), hits: used, ok: true };
}

export function renderGroove() {
  const b = $('.sgroove');
  if (!b) return;
  b.classList.toggle('on', S.grooveOn);
  const g = S.groove || new Array(16).fill(0);
  $$('.groove-view i').forEach((el, i) => {
    el.style.transform = `translateX(${(S.grooveOn ? g[i] : 0) * 14}px)`; // each tick shows how late (right) or early (left) that 16th is
    el.classList.toggle('q', i % 4 === 0);
  });
  $('.groove-note').textContent = S.grooveOn ? `8THS ${ms(g, 2)} · 16THS ${ms(g, 1)}` : '';
}
// average push of the off-beat 8ths (k=2) or 16ths (k=1), in ms at the current tempo
function ms(g: number[], k: number) {
  const idx = Array.from({ length: 16 }, (_, i) => i).filter((i) => (k === 2 ? i % 4 === 2 : i % 2 === 1));
  const v = (idx.reduce((a, i) => a + g[i], 0) / idx.length) * stepDur() * 1000;
  return `${v >= 0 ? '+' : ''}${Math.round(v)}MS`;
}
/** turn the groove on (reading it from the sample) or off */
export function toggleGroove(on = !S.grooveOn) {
  if (on) {
    const r = analyzeGroove();
    if (!r.ok) { toast(r.why); S.grooveOn = false; renderGroove(); return false; }
    S.groove = r.offsets; S.grooveOn = true;
    toast(`Groove read from ${r.hits} hits in the sample. Drums and chops now follow it (tracks with their own swing keep it).`);
  } else S.grooveOn = false;
  renderGroove(); changed();
  return S.grooveOn;
}
/** the sample changed: read its groove again (quietly) */
export function refreshGroove() {
  if (!S.grooveOn) return;
  const r = analyzeGroove();
  if (r.ok) { S.groove = r.offsets; renderGroove(); }
}
