import { FX, PAD_DEF, attackSec, clamp, cutoffHz, decaySec, fadeSec, fmt, lfoHz, releaseSec, xfadeSec } from '../config';
import { LEARN, S } from '../state';
import { updateFx } from '../engine';
import { padRegion } from '../voices';
import { changed } from '../projects';
import { $, $$ } from './panel';
import { renderPads } from './pads';
import { renderPadDragChip } from './drag';

// ---------------- knobs (shared by PAD and FX)
export function makeKnob(wrap, { label, min, max, get, set, commit, fmt: f, def, id, learnLabel }: { label: string; min: number; max: number; get: () => number; set: (v: number) => void; commit?: () => void; fmt: (v: number) => string; def: number; id?: string; learnLabel?: string }) {
  const k = document.createElement('div');
  k.className = 'knob';
  if (id) k.dataset.learn = id;
  k.innerHTML = `<div class="cap"><i></i></div><span class="lbl">${label}</span><em class="lcdbox"></em>`;
  const cap = k.querySelector('.cap') as HTMLElement;
  // a screen reader and the keyboard see a slider: Tab to it, arrows / Page Up / Page Down / Home / End
  cap.tabIndex = 0;
  cap.setAttribute('role', 'slider');
  cap.setAttribute('aria-label', learnLabel || label);
  cap.setAttribute('aria-valuemin', String(min));
  cap.setAttribute('aria-valuemax', String(max));
  const render = () => {
    const v = get();
    cap.style.transform = `rotate(${-135 + (270 * (v - min)) / (max - min)}deg)`;
    k.querySelector('em').textContent = f(v);
    cap.setAttribute('aria-valuenow', String(v));
    cap.setAttribute('aria-valuetext', f(v));
  };
  const setV = (v) => { v = clamp(Math.round(v), min, max); if (v === get()) return false; set(v); render(); return true; };
  cap.addEventListener('keydown', (e) => {
    const big = Math.max(1, Math.round((max - min) / 10)), small = e.shiftKey ? big : 1;
    const to = { ArrowUp: get() + small, ArrowRight: get() + small, ArrowDown: get() - small, ArrowLeft: get() - small,
      PageUp: get() + big, PageDown: get() - big, Home: min, End: max }[e.key];
    if (to == null) return;
    e.preventDefault();
    if (setV(to) && commit) commit();
  });
  cap.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    try { cap.setPointerCapture(e.pointerId); } catch (er) { /* synthetic */ }
    const y0 = e.clientY, v0 = get();
    let moved = false;
    const mv = (ev) => { if (setV(v0 + ((y0 - ev.clientY) / 140) * (max - min))) moved = true; };
    const up = () => {
      cap.removeEventListener('pointermove', mv);
      ['pointerup', 'pointercancel', 'lostpointercapture'].forEach((t) => cap.removeEventListener(t, up));
      if (moved && commit) commit();
    };
    cap.addEventListener('pointermove', mv);
    ['pointerup', 'pointercancel', 'lostpointercapture'].forEach((t) => cap.addEventListener(t, up));
  });
  cap.addEventListener('dblclick', () => { if (setV(def) && commit) commit(); });
  cap.addEventListener('wheel', (e) => { e.preventDefault(); if (setV(get() + (e.deltaY < 0 ? 1 : -1) * Math.max(1, (max - min) / 50)) && commit) commit(); }, { passive: false });
  wrap.appendChild(k);
  if (id) LEARN.set(id, { label: learnLabel || label, kind: 'cont', apply: (v) => { if (setV(min + v * (max - min)) && commit) commit(); } });
  return { render };
}
const pct = (v) => `${v}%`;
const khz = (v) => `${(FX.toneHz(v) / 1000).toFixed(1)}K`;
const ms = (s) => (s >= 1 ? `${s.toFixed(1)}S` : `${Math.round(s * 1000)}MS`);
export const fxKnobs = [];
// [parameter, label, min, max, how to show the value]
type KnobSpec = [string, string, number, number, (v: number) => string];
const FX_KNOBS: Record<string, KnobSpec[]> = {
  sat: [['drive', 'DRIVE', 0, 100, pct], ['tone', 'TONE', 0, 100, khz], ['bits', 'BITS', 4, 16, (v) => (v >= 16 ? 'OFF' : `${v}BIT`)]],
  lofi: [['crackle', 'CRACKLE', 0, 100, pct], ['hiss', 'HISS', 0, 100, pct], ['wow', 'WOW', 0, 100, pct], ['flutter', 'FLUTTER', 0, 100, pct]],
  delay: [['div', 'TIME', 0, 5, (v) => FX.DIVS[v][0]], ['feedback', 'FDBK', 0, 90, pct], ['tone', 'TONE', 0, 100, khz], ['mix', 'MIX', 0, 100, pct]],
  reverb: [['size', 'SIZE', 0, 100, (v) => `${FX.reverbSeconds(v).toFixed(1)}S`], ['tone', 'TONE', 0, 100, khz], ['mix', 'MIX', 0, 100, pct]],
  side: [['depth', 'DEPTH', 0, 100, pct], ['release', 'RELEASE', 0, 100, (v) => ms(0.04 + (v / 100) * 0.56)]],
};
const padKnobs = [];
const PAD_KNOBS: Record<string, KnobSpec[]> = {
  lvl: [['tune', 'TUNE', -24, 24, (v) => `${v > 0 ? '+' : ''}${v}ST`], ['vol', 'VOLUME', 0, 150, pct], ['pan', 'PAN', -100, 100, (v) => (v === 0 ? 'C' : v < 0 ? `L${-v}` : `R${v}`)]],
  env: [['attack', 'ATTACK', 0, 100, (v) => ms(attackSec(v))], ['decay', 'DECAY', 0, 100, (v) => (v >= 100 ? 'HOLD' : ms(decaySec(v)))], ['release', 'RELEASE', 0, 100, (v) => ms(releaseSec(v))], ['fadeOut', 'FADE OUT', 0, 100, (v) => (v ? ms(fadeSec(v)) : 'OFF')], ['loopXfade', 'XFADE', 0, 100, (v) => (v ? ms(xfadeSec(v)) : 'OFF')]],
  flt: [['cutoff', 'CUTOFF', 0, 100, (v) => (v >= 100 ? 'OPEN' : `${(cutoffHz(v) / 1000).toFixed(1)}K`)], ['reso', 'RESO', 0, 100, pct], ['fenv', 'ENV', -100, 100, (v) => `${v > 0 ? '+' : ''}${v}`],
    ['lfoRate', 'LFO RATE', 0, 100, (v) => `${lfoHz(v).toFixed(1)}HZ`], ['lfoAmt', 'LFO AMT', 0, 100, pct]],
};
export function renderPadPage() {
  if (S.src && S.editPad > S.markers.length) S.editPad = 0;
  const i = S.editPad;
  const P = S.padParams[i];
  const reg = padRegion(i);
  const len = reg && S.procBuf ? ((reg[1] - reg[0]) * S.procBuf.duration) / Math.pow(2, P.tune / 12) : 0;
  $('.pad-title').textContent = `PAD ${String(i + 1).padStart(2, '0')}${len ? ` · ${fmt(len)}` : S.src ? ' · EMPTY (ADD CHOPS)' : ''}`;
  $$('.pm').forEach((b) => b.classList.toggle('on', b.dataset.mode === P.mode));
  $$('.pc').forEach((b) => b.classList.toggle('sel', +b.dataset.choke === P.choke));
  const pl = $('.player');
  if (pl) pl.value = String(P.layer || 0);
  $('.prev').classList.toggle('on', P.reverse);
  padKnobs.forEach((k) => k.render());
  renderPads();
  renderPadDragChip();
}

export function initUiKnobs() {
  Object.entries(FX_KNOBS).forEach(([mod, list]) => {
    const wrap = $(`.module[data-mod="${mod}"] .knobs`);
    list.forEach(([param, label, min, max, f]) => fxKnobs.push(makeKnob(wrap, {
      label, min, max, fmt: f, def: FX.DEFAULTS[mod][param], id: `fx.${mod}.${param}`, learnLabel: `${mod.toUpperCase()} ${label}`,
      get: () => S.fx[mod][param],
      set: (v) => { S.fx[mod][param] = v; updateFx(); },
      commit: changed,
    })));
  });
  Object.entries(PAD_KNOBS).forEach(([grp, list]) => {
    const wrap = $(`.knobs[data-grp="${grp}"]`);
    list.forEach(([param, label, min, max, f]) => padKnobs.push(makeKnob(wrap, {
      label, min, max, fmt: f, def: PAD_DEF[param], id: `pad.${param}`, learnLabel: `PAD ${label}`,
      get: () => S.padParams[S.editPad][param],
      set: (v) => { S.padParams[S.editPad][param] = v; if (param === 'tune') renderPadPage(); },
      commit: changed,
    })));
  });
}
