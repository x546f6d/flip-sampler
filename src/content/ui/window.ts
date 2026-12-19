import { clamp } from '../config';
import { S } from '../state';
import { initAudio, resumeAudio } from '../engine';
import { connectMidi } from '../midi';
import { releaseAllPads, setErasing } from '../live';
import { prefsSoon, restoreSession } from '../projects';
import { $ } from './panel';
import { releasePerfHolds } from './perform';
import { renderStems } from './stems';
import { drawWave } from './wave';
import { on } from './wire';
import { animate } from './preview';

export let panel;
let pill;
export function setView(v) {
  S.view = v;
  panel.hidden = v !== 'open';
  pill.hidden = v !== 'pill';
  if (v === 'open') {
    S.active = true;
    initAudio(); placePanel(); requestAnimationFrame(drawWave); restoreSession();
    if (S.tab === 'stems') requestAnimationFrame(renderStems);
    if (S.midi.auto && !S.midi.direct && !S.midi.blocked) connectMidi(true);
    if (S.playing || S.preview) animate();
  } else {
    setErasing(false);
    releasePerfHolds();
    releaseAllPads();
  }
  prefsSoon();
}
export function placePanel() {
  const w = panel.offsetWidth || (S.wide ? 996 : 520);
  const h = panel.offsetHeight || 640;
  const pos = S.pos2 || { x: window.innerWidth - w - 24, y: 64 };
  pos.x = clamp(pos.x, 4, Math.max(4, window.innerWidth - w - 4));
  pos.y = clamp(pos.y, 4, Math.max(4, window.innerHeight - Math.min(h, 120)));
  panel.style.left = pos.x + 'px';
  panel.style.top = pos.y + 'px';
  panel.style.maxHeight = `${Math.max(240, window.innerHeight - pos.y - 8)}px`;
}
let header;

export function initUiWindow() {

  // ---------------- window: open / pill / hidden, dragging
  panel = $('.panel');
  pill = $('.pill');
  pill.addEventListener('click', (e) => {
    if (e.target.classList.contains('pill-x')) { setView('hidden'); return; }
    setView('open');
    resumeAudio();
  });
  on('.min', 'click', () => setView('pill'));
  on('.close', 'click', () => setView('hidden'));
  window.addEventListener('resize', () => S.view === 'open' && placePanel());
  header = $('header');
  header.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || e.target.closest('button')) return;
    const r = panel.getBoundingClientRect();
    const ox = e.clientX - r.left, oy = e.clientY - r.top;
    try { header.setPointerCapture(e.pointerId); } catch (er) { /* synthetic */ }
    const mv = (ev) => { S.pos2 = { x: ev.clientX - ox, y: ev.clientY - oy }; placePanel(); };
    const up = () => {
      header.removeEventListener('pointermove', mv);
      ['pointerup', 'pointercancel', 'lostpointercapture'].forEach((t) => header.removeEventListener(t, up));
      prefsSoon();
    };
    header.addEventListener('pointermove', mv);
    ['pointerup', 'pointercancel', 'lostpointercapture'].forEach((t) => header.addEventListener(t, up));
  });
}
