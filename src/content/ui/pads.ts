import { renderDragChips } from './drag';
import { NPADS, PERF, ROWS, TRACKS, fmt, padKey } from '../config';
import { S } from '../state';
import { resumeAudio } from '../engine';
import { levelValue, padBounds, padRegion, playPad } from '../voices';
import { audible } from '../sequencer';
import { PERF_PADS, padDown, padUp, selectPad } from '../live';
import { $, escapeHtml } from './panel';
import { animate } from './preview';

// ---------------- pads
function buildPadGrid(el, mini) {
  const list = [];
  for (let row = 3; row >= 0; row--) {
    for (let col = 0; col < 4; col++) {
      const i = row * 4 + col;
      const b = document.createElement('button');
      b.className = 'pad';
      b.innerHTML = mini ? `<b>${i + 1}</b>` : `<b>${i + 1}</b><small></small><u>${padKey(i).toUpperCase()}</u>`;
      list[i] = b;
      el.appendChild(b);
    }
  }
  return list;
}
export let padEls;
let editPadEls;
let chopPadsEl;
export function renderChopSelector() {
  [...chopPadsEl.children].forEach((b, i) => {
    b.classList.toggle('on', i === S.editPad);
    b.disabled = i > S.markers.length;
  });
}
export function renderPads() {
  const count = S.markers.length + 1;
  if (S.editPad > count - 1 && S.src) S.editPad = 0;
  const dur = S.procBuf ? S.procBuf.duration : 0;
  const b = padBounds();
  padEls.forEach((p, i) => {
    let ok, txt = '', title = String(i + 1);
    p.classList.toggle('muted', false); p.classList.toggle('soloed', false); p.classList.toggle('perf', false);
    if (S.bank === 'C') {
      if (i < TRACKS.length) {
        const tr = TRACKS[i];
        ok = true;
        title = (i < ROWS.length ? S.labels[i] || tr : tr).toUpperCase();
        txt = S.solo[tr] ? 'SOLO' : audible(tr) ? 'ON' : 'MUTED';
        p.classList.toggle('muted', !audible(tr));
        p.classList.toggle('soloed', !!S.solo[tr]);
      } else if (PERF_PADS[i]) {
        ok = true;
        p.classList.add('perf');
        title = PERF_PADS[i] === 'tape' ? 'TAPE STOP' : `STUTTER ${PERF.STUTTERS[+PERF_PADS[i].slice(1)][0]}`;
        txt = 'HOLD';
      } else ok = false;
    } else if (S.bank === 'B') {
      ok = i < ROWS.length && !!S.kitBuffers[i];
      title = ok ? (S.labels[i] || '').toUpperCase() : '';
    } else if (S.levels.on) {
      ok = !!S.src && !!padRegion(S.editPad);
      const v = levelValue(S.levels.param, i);
      const t = v + S.padParams[S.editPad].tune;
      txt = S.levels.param === 'tune' ? `${t >= 0 ? '+' : ''}${t}ST` : S.levels.param === 'vol' ? `${Math.round(v * 100)}%` : S.levels.param === 'cutoff' ? `F${v}` : `D${v}`;
    } else {
      ok = !!S.src && i < count;
      txt = ok && dur ? fmt(((b[i + 1] - b[i]) * dur) / Math.pow(2, S.padParams[i].tune / 12)) : '';
    }
    p.querySelector('b').textContent = title;
    p.classList.toggle('off', !ok);
    p.classList.toggle('edit', S.bank === 'A' && i === S.editPad && !S.levels.on);
    p.querySelector('small').textContent = txt;
  });
  editPadEls.forEach((p, i) => {
    p.classList.toggle('off', !S.src || i >= count);
    p.classList.toggle('edit', i === S.editPad);
  });
  renderChopSelector();
  renderDragChips();
}
export function flashPad(i) {
  const p = padEls[i];
  if (!p) return;
  if (typeof p.animate === 'function') {
    p.animate([
      { filter: 'brightness(1.35)', transform: 'translateY(1px)' },
      { filter: 'brightness(1)', transform: 'translateY(0)' },
    ], { duration: 120, easing: 'ease-out' });
  } else {
    p.classList.remove('hit');
    requestAnimationFrame(() => p.classList.add('hit'));
  }
}
export function renderRecent() {
  $('.recent').innerHTML = '<option value="">RECENT SAMPLES</option>' + S.recent.map((r, i) => `<option value="${i}">${escapeHtml(r.name.slice(0, 60))}</option>`).join('');
}

export function initUiPads() {
  padEls = buildPadGrid($('.main-pads'), false);
  padEls.forEach((b, i) => {
    const key = 'm' + i;
    b.addEventListener('pointerdown', (e) => { if (e.button !== 0) return; e.preventDefault(); try { b.setPointerCapture(e.pointerId); } catch (er) { /* synthetic */ } padDown(i, e.shiftKey ? 0.55 : 1, key, e.shiftKey); });
    ['pointerup', 'pointercancel', 'lostpointercapture'].forEach((t) => b.addEventListener(t, () => padUp(key)));
    b.setAttribute('aria-label', `Pad ${i + 1}, key ${padKey(i).toUpperCase()}`);
    // Enter on a focused pad plays it (a mouse click already played it on pointerdown)
    b.addEventListener('click', (e) => { if (e.detail === 0) { padDown(i, 1, 'e' + i); setTimeout(() => padUp('e' + i), 150); } });
  });
  editPadEls = buildPadGrid($('.edit-pads'), true);
  editPadEls.forEach((b, i) => {
    const playEdit = () => {
      if (S.ctx && S.ctx.state === 'running') {
        if (padRegion(i)) playPad(S.live, i, S.ctx.currentTime, { vel: 1 });
        selectPad(i);
        animate();
        return;
      }
      selectPad(i);
      resumeAudio().then(() => {
        if (padRegion(i)) playPad(S.live, i, S.ctx.currentTime, { vel: 1 });
        animate();
      });
    };
    b.addEventListener('pointerdown', (e) => { if (e.button !== 0) return; e.preventDefault(); playEdit(); });
    b.addEventListener('click', (e) => { if (e.detail === 0) playEdit(); });
  });
  chopPadsEl = $('.chop-pads');
  for (let i = 0; i < NPADS; i++) {
    const b = document.createElement('button');
    b.className = 'k xs';
    b.textContent = String(i + 1);
    b.addEventListener('click', () => {
      if (S.ctx && S.ctx.state === 'running') {
        if (padRegion(i)) playPad(S.live, i, S.ctx.currentTime, {});
        selectPad(i);
        return;
      }
      selectPad(i);
      resumeAudio().then(() => { if (padRegion(i)) playPad(S.live, i, S.ctx.currentTime, {}); });
    });
    chopPadsEl.appendChild(b);
  }
}
