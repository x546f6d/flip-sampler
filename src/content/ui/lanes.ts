// Step lanes under the grid: pick VELOCITY / CHANCE / ROLL / NUDGE and a track, then drag up and down
// across the 16 steps to draw values (like an automation lane). Double-click a step to reset it.
import { ROWS, clamp } from '../config';
import { S, curPat } from '../state';
import { LANE_DEF, LANE_RANGE, laneOf, setLane } from '../sequencer';
import { changed } from '../projects';
import { $, $$ } from './panel';

const FMT = {
  vel: (v) => String(v),
  prob: (v) => `${v}%`,
  roll: (v) => (v > 1 ? `×${v}` : '·'),
  nudge: (v) => (v ? `${v > 0 ? '+' : ''}${v}` : '0'),
};
let laneEl: HTMLElement;
const cellEls: HTMLElement[] = [];

export function renderLane() {
  if (!laneEl) return;
  const pat = curPat();
  const r = S.laneTrack, name = S.lane;
  const [lo, hi] = LANE_RANGE[name];
  for (let s = 0; s < 16; s++) {
    const step = S.gridPage * 16 + s;
    const v = laneOf(pat, r, name, step);
    const c = cellEls[s];
    const fill = c.firstElementChild as HTMLElement;
    if (name === 'nudge') { // a bar from the middle, left or right of the grid line
      const f = (v - lo) / (hi - lo);
      fill.style.bottom = `${Math.min(f, 0.5) * 100}%`;
      fill.style.height = `${Math.abs(f - 0.5) * 100}%`;
    } else {
      fill.style.bottom = '0';
      fill.style.height = `${((v - lo) / (hi - lo)) * 100}%`;
    }
    c.querySelector('em').textContent = FMT[name](v);
    const hit = r === 'chops' ? pat.chops[step] > 0 : pat.rows[r][step] > 0;
    c.classList.toggle('has', hit);
    c.classList.toggle('def', v === LANE_DEF[name]);
    c.setAttribute('aria-valuenow', String(v));
    c.setAttribute('aria-label', `Step ${step + 1} ${name}: ${FMT[name](v)}`);
  }
  $$('.laneb').forEach((b) => b.classList.toggle('sel', b.dataset.lane === name));
  const sel = $('.lane-track') as HTMLSelectElement;
  const sig = S.labels.join('\0');
  if (sel.dataset.sig !== sig) {
    sel.dataset.sig = sig;
    sel.textContent = '';
    [...ROWS.map((row, i) => [row, (S.labels[i] || row).toUpperCase()]), ['chops', 'CHOPS']].forEach(([k, l]) => {
      const o = document.createElement('option');
      o.value = k;
      o.textContent = l;
      sel.appendChild(o);
    });
  }
  sel.value = r;
}

export function initUiLanes() {
  laneEl = $('.lane');
  for (let s = 0; s < 16; s++) {
    const c = document.createElement('div');
    c.className = 'lc' + (s % 4 === 0 ? ' beat' : '');
    c.setAttribute('role', 'slider');
    c.innerHTML = '<i></i><em></em>';
    cellEls.push(c);
    laneEl.appendChild(c);
  }
  // the 16 steps line up with the grid's columns: find the step from where the cells are
  const stepAt = (x: number) => {
    const a = cellEls[0].getBoundingClientRect(), b = cellEls[15].getBoundingClientRect();
    return clamp(Math.floor(((x - a.left) / (b.right - a.left)) * 16), 0, 15);
  };
  // draw: press and drag across the steps
  const paint = (e: PointerEvent) => {
    const rect = cellEls[0].getBoundingClientRect();
    const s = stepAt(e.clientX);
    const f = clamp(1 - (e.clientY - rect.top) / rect.height, 0, 1);
    const [lo, hi] = LANE_RANGE[S.lane];
    let v = Math.round(lo + f * (hi - lo));
    if (S.lane === 'nudge' && Math.abs(v) < 4) v = 0; // easy to get back to the grid
    // a fast drag can jump over steps: draw a straight line from the last step painted
    const from = last ? last.s : s;
    for (let k = Math.min(from, s); k <= Math.max(from, s); k++) {
      const t = s === from ? 1 : (k - from) / (s - from);
      setLane(curPat(), S.laneTrack, S.lane, S.gridPage * 16 + k, last && k !== s ? Math.round(last.v + (v - last.v) * t) : v);
    }
    last = { s, v };
    renderLane();
  };
  let last: { s: number; v: number } | null = null;
  laneEl.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    try { laneEl.setPointerCapture(e.pointerId); } catch (er) { /* synthetic */ }
    last = null;
    paint(e);
    const up = () => {
      laneEl.removeEventListener('pointermove', paint);
      ['pointerup', 'pointercancel', 'lostpointercapture'].forEach((t) => laneEl.removeEventListener(t, up));
      changed();
    };
    laneEl.addEventListener('pointermove', paint);
    ['pointerup', 'pointercancel', 'lostpointercapture'].forEach((t) => laneEl.addEventListener(t, up));
  });
  // (clicks land on the lane itself while it holds the pointer, so find the step from x)
  laneEl.addEventListener('dblclick', (e) => {
    const s = stepAt(e.clientX);
    setLane(curPat(), S.laneTrack, S.lane, S.gridPage * 16 + s, LANE_DEF[S.lane]);
    renderLane(); changed();
  });
  $$('.laneb').forEach((b) => b.addEventListener('click', () => { S.lane = b.dataset.lane; renderLane(); }));
  $('.lane-track').addEventListener('change', (e) => { S.laneTrack = e.target.value; renderLane(); });
  renderLane();
}
