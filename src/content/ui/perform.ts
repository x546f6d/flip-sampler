import { PATS, ROWS } from '../config';
import { LEARN, S } from '../state';
import { resumeAudio } from '../engine';
import { liveMuteChanged, perfAction, toggleMute } from '../live';
import { changed } from '../projects';
import { $, $$ } from './panel';
import { makeKnob } from './knobs';
import { renderMutes } from './grid';
import { setWaveView, zoomAt } from './wave';
import { toast } from './updaters';
import { on } from './wire';

export let perfKnob;
export function renderPerfButtons() {
  $$('.hold').forEach((b) => {
    const w = b.dataset.perf;
    const lit = !!S.perf && (w === 'tape' ? S.perf.tapeOn : S.perf.stuttering && S.stutKey === w);
    b.classList.toggle('lit', lit);
  });
}
// mark it held at once: a quick tap can let go before the audio engine has woken up
const holdDown = async (b) => { b.classList.add('on'); await resumeAudio(); if (b.classList.contains('on')) perfAction(b.dataset.perf, true); };
const holdUp = (b) => { if (!b.classList.contains('on')) return; b.classList.remove('on'); perfAction(b.dataset.perf, false); };
export const releasePerfHolds = () => $$('.hold.on').forEach(holdUp);
const center = () => (S.wview[0] + S.wview[1]) / 2;

export function initUiPerform() {

  // ---------------- performance strip + zoom buttons + learnable controls
  perfKnob = makeKnob($('.perf-knob'), {
    label: 'DJ FILTER', min: -100, max: 100, def: 0, id: 'perf.filter', learnLabel: 'DJ FILTER',
    get: () => S.perfFilter, set: (v) => { S.perfFilter = v; if (S.perf) S.perf.setFilter(v); },
    fmt: (v) => (v === 0 ? 'OFF' : v < 0 ? `LP ${-v}` : `HP ${v}`),
  });
  $$('.hold').forEach((b) => {
    b.addEventListener('pointerdown', (e) => { if (e.button !== 0) return; e.preventDefault(); try { b.setPointerCapture(e.pointerId); } catch (er) { /* noop */ } holdDown(b); });
    ['pointerup', 'pointercancel', 'lostpointercapture'].forEach((t) => b.addEventListener(t, () => holdUp(b)));
    LEARN.set(b.dataset.learn, { label: b.dataset.perf === 'tape' ? 'TAPE STOP' : `STUTTER ${b.textContent}`, kind: 'hold', apply: (_v, kind) => (kind === 'on' ? holdDown(b) : holdUp(b)) });
  });
  $$('.mb.wide, .sb.wide').forEach((b) => b.addEventListener('click', () => toggleMute(b.dataset.track, b.classList.contains('sb'))));
  on('.unmute', 'click', () => { S.mute = {}; S.solo = {}; liveMuteChanged(); renderMutes(); changed(); });
  $$('[data-learn^="mute."], [data-learn^="solo."]').forEach((b) => {
    const [kind, tr] = b.dataset.learn.split('.');
    const label = `${kind.toUpperCase()} ${(ROWS.includes(tr) ? S.labels[ROWS.indexOf(tr)] || tr : tr).toUpperCase()}`;
    LEARN.set(b.dataset.learn, { label, kind: 'btn', apply: (_v, k) => { if (k === 'on') toggleMute(tr, kind === 'solo'); } });
  });
  on('.snap', 'click', () => { S.snap = !S.snap; $('.snap').classList.toggle('on', S.snap); changed(); toast(S.snap ? 'SNAP on: cuts land on zero crossings (no clicks).' : 'SNAP off.'); });
  on('.z-in', 'click', () => zoomAt(center(), 0.5));
  on('.z-out', 'click', () => zoomAt(center(), 2));
  on('.z-fit', 'click', () => setWaveView(0, 1));
  on('.z-sel', 'click', () => { const pad = (S.sel[1] - S.sel[0]) * 0.03; setWaveView(S.sel[0] - pad, S.sel[1] + pad); });
  [['pitch', 'PITCH'], ['speed', 'SPEED'], ['formant-shift', 'FORMANT'], ['filter', 'FILTER'], ['rate', 'RATE'], ['bits', 'BITS'], ['swing', 'SWING'], ['hum', 'HUMANIZE'], ['dvol', 'DRUMS VOL'], ['svol', 'SAMPLE VOL'], ['kvol', 'KEYS VOL'], ['cvol', 'CLICK VOL'], ['nv-val', 'NOTE VARIATION']]
    .forEach(([cls, label]) => {
      const el = $('.' + cls);
      el.dataset.learn = 'fader.' + cls;
      LEARN.set('fader.' + cls, {
        label, kind: 'cont',
        apply: (v) => { const min = +el.min, max = +el.max, step = +el.step || 1; el.value = Math.round((min + v * (max - min)) / step) * step; el.dispatchEvent(new Event('input')); },
      });
    });
  [['.t-play', 'PLAY / STOP'], ['.t-rec', 'REC'], ['.t-click', 'CLICK'], ['.t-cnt', 'COUNT-IN'], ['.t-song', 'SONG'], ['.t-tap', 'TAP TEMPO'], ['.capture', 'CAPTURE'], ['.grab', 'LAST 15S'],
    ['.play', 'PREVIEW'], ['.nr', 'NOTE REPEAT'], ['.lv', '16 LEVELS'], ['.full-lv', 'FULL LEVEL'], ['.loops', 'LOOP SAMPLE'], ['.gen', 'GENERATE KEYS'], ['.unmute', 'UNMUTE ALL'],
    ['.bank[data-bank="A"]', 'BANK A'], ['.bank[data-bank="B"]', 'BANK B'], ['.bank[data-bank="C"]', 'BANK C'],
    ...['sat', 'lofi', 'delay', 'reverb', 'side'].map((m) => [`.fxon[data-mod="${m}"]`, `${m.toUpperCase()} ON`]),
    ...PATS.map((p) => [`.patb[data-pat="${p}"]`, `PATTERN ${p}`])]
    .forEach(([sel, label]) => {
      const el = $(sel);
      const id = 'btn.' + label.toLowerCase().replace(/[^a-z0-9]+/g, '-');
      el.dataset.learn = id;
      LEARN.set(id, { label, kind: 'btn', apply: (_v, k) => { if (k === 'on') el.click(); } });
    });
}
