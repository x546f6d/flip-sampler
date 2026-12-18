import { redo, undo } from '../history';
import { KEYROWS } from '../config';
import { S } from '../state';
import { resumeAudio } from '../engine';
import { stopBeat, toggleBeat } from '../sequencer';
import { padDown, padUp } from '../live';
import { stopStemPreview } from '../stems';
import { host } from './panel';
import { playSelection, stopPreview } from './preview';
import { panel } from './window';

const padForCode = (code) => {
  const m = /^(?:Key([A-Z])|Digit([0-9]))$/.exec(code || '');
  if (!m) return -1;
  const k = (m[1] || m[2]).toLowerCase();
  for (let r = 0; r < 4; r++) { const c = KEYROWS[r].indexOf(k); if (c >= 0) return r * 4 + c; }
  return -1;
};
const isTyping = (e) => {
  const t = e.composedPath()[0];
  return !!t && (t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable
    || (t.tagName === 'INPUT' && !['range', 'checkbox', 'radio', 'button'].includes(t.type)));
};

export function initUiKeyboard() {

  // ---------------- keyboard (only while the panel is what you're using)
  host.addEventListener('pointerdown', () => { S.active = true; panel.classList.add('active'); resumeAudio(); }, true);
  document.addEventListener('pointerdown', (e) => {
    if (!e.composedPath().includes(host)) { S.active = false; panel.classList.remove('active'); }
  }, true);
  document.addEventListener('focusin', (e) => {
    if (!e.composedPath().includes(host)) { S.active = false; panel.classList.remove('active'); }
  }, true);
  window.addEventListener('keyup', (e) => {
    const pi = padForCode(e.code);
    if (pi >= 0 && S.held.has('k' + e.code)) { padUp('k' + e.code); e.stopImmediatePropagation(); return; }
    if (!e.composedPath().includes(host) && S.active && S.view === 'open' && !isTyping(e) && (pi >= 0 || e.code === 'Space')) e.stopImmediatePropagation();
  }, true);
  window.addEventListener('keypress', (e) => { if (!e.composedPath().includes(host) && S.active && S.view === 'open' && !isTyping(e)) e.stopImmediatePropagation(); }, true);
  window.addEventListener('keydown', (e) => {
    // Ctrl/Cmd+Z = undo, Ctrl/Cmd+Shift+Z or Ctrl+Y = redo (text boxes keep their own undo)
    if (S.active && S.view === 'open' && (e.ctrlKey || e.metaKey) && !e.altKey && !isTyping(e) && (e.code === 'KeyZ' || e.code === 'KeyY')) {
      if (e.code === 'KeyY' || e.shiftKey) redo(); else undo();
      e.preventDefault(); e.stopImmediatePropagation(); return;
    }
    if (S.active && S.view === 'open' && !e.ctrlKey && !e.metaKey && !e.altKey && !isTyping(e)) {
      let handled = true;
      const pi = padForCode(e.code);
      if (pi >= 0) { if (!e.repeat) padDown(pi, e.shiftKey ? 0.55 : 1, 'k' + e.code, e.shiftKey); }
      else if (e.code === 'Space') { if (!e.repeat) toggleBeat(); }
      else if (e.code === 'KeyP') { if (!e.repeat) playSelection(); }
      else if (e.key === 'Escape') { stopPreview(); stopStemPreview(); if (S.playing) stopBeat(); }
      else handled = false;
      if (handled) { e.preventDefault(); e.stopImmediatePropagation(); return; }
    }
  }, true);
  // keys typed inside the panel (knobs, fields) reach their controls, then stop at the panel
  ['keydown', 'keyup', 'keypress'].forEach((t) => host.addEventListener(t, (e) => e.stopPropagation()));
  window.addEventListener('blur', () => [...S.held.keys()].forEach(padUp));
}
