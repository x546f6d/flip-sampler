import { aiStatus } from '../ai';
import { S } from '../state';
import { analyzeKeys } from '../keys';
import { prefsSoon, renderProjects } from '../projects';
import { $, $$ } from './panel';
import { renderPadPage } from './knobs';
import { renderSong } from './grid';
import { renderStems } from './stems';
import { syncKeysControls } from './keys';
import { drawWave } from './wave';
import { syncBeatControls, syncPerform, toast, updateTransport } from './updaters';
import { on } from './wire';
import { cancelLearn, renderMidi } from '../midi';
import { stopStemPreview } from '../stems';
import { panel } from './window';

// ---------------- simple / pro
const PRO_TABS = ['pad', 'stems', 'fx', 'keys', 'midi'];
export function setPro(on: boolean, quiet = false) {
  S.pro = on;
  panel.classList.toggle('simple', !on);
  $('.pro-btn').classList.toggle('on', on);
  if (!on) {
    // leave nothing switched on that simple mode can't show or switch off
    if (PRO_TABS.includes(S.tab)) setTab('sample');
    cancelLearn();
    stopStemPreview();
    S.bank = 'A'; S.levels.on = false; S.nr.on = false; S.rec.armed = false; S.click = false;
    if (S.song.on) { S.song.on = false; renderSong(); }
    syncPerform(); syncBeatControls(); updateTransport();
  }
  if (!quiet) toast(on ? 'PRO: every feature is showing.' : 'SIMPLE: just sample, beat and export. Press PRO for everything.');
  prefsSoon();
}

// modes
export function setTab(t) {
  S.tab = t;
  $$('.modes button').forEach((b) => b.classList.toggle('on', b.dataset.tab === t));
  $$('.page').forEach((p) => (p.hidden = p.dataset.page !== t));
  $('.lcd-mode').textContent = t.toUpperCase();
  if (t === 'stems') { requestAnimationFrame(renderStems); if (S.pro) aiStatus(); }
  if (t === 'keys') { analyzeKeys(); syncKeysControls(); }
  if (t === 'pad') renderPadPage();
  if (t === 'disk') renderProjects();
  if (t === 'midi') renderMidi();
  requestAnimationFrame(drawWave);
  prefsSoon();
}

export function initUiMode() {
  on('.pro-btn', 'click', () => setPro(!S.pro));
  $$('.modes button').forEach((b) => b.addEventListener('click', () => setTab(b.dataset.tab)));
}
