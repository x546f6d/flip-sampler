import { aiStatus } from '../ai';
import { S } from '../state';
import { analyzeKeys } from '../keys';
import { renderCrate } from '../crate';
import { liveMuteChanged, setErasing } from '../live';
import { stopBeat, toggleBeat } from '../sequencer';
import { prefsSoon, renderProjects } from '../projects';
import { $, $$ } from './panel';
import { renderPadPage } from './knobs';
import { perfKnob, releasePerfHolds } from './perform';
import { renderMutes, renderSong } from './grid';
import { renderStems } from './stems';
import { syncKeysControls } from './keys';
import { drawWave } from './wave';
import { syncBeatControls, syncPerform, toast, updateTransport } from './updaters';
import { on } from './wire';
import { cancelLearn, renderMidi } from '../midi';
import { stopStemPreview } from '../stems';
import { panel, placePanel } from './window';

function syncPadsDock() {
  const dock = $('.col-pads');
  if (dock) dock.hidden = !S.wide && S.tab !== 'sample';
}

export function setWide(on: boolean, quiet = false) {
  S.wide = on;
  panel.classList.toggle('wide', on);
  const btn = $('.wide-btn');
  if (btn) btn.classList.toggle('on', on);
  syncPadsDock();
  if (S.view === 'open') { placePanel(); requestAnimationFrame(drawWave); }
  if (!quiet) toast(on ? 'WIDE MPC layout: 4×4 pads stay visible on the right.' : 'Compact single-column layout.');
  prefsSoon();
}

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
    releasePerfHolds();
    S.perfFilter = 0;
    if (S.perf) S.perf.setFilter(0);
    if (perfKnob) perfKnob.render();
    S.mute = {}; S.solo = {}; liveMuteChanged(); renderMutes();
    setErasing(false);
    S.bank = 'A'; S.levels.on = false; S.nr.on = false; S.fullLevel = false; S.nv = { param: 'off', val: 0 }; S.rec.armed = false; S.click = false; S.countIn = false;
    if (S.song.on) {
      S.song.on = false; renderSong();
      if (S.playing) { stopBeat(); toggleBeat(); }
    }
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
  if (panel) panel.scrollTop = 0;
  const cm = $('.col-main');
  if (cm) cm.scrollTop = 0;
  syncPadsDock();
  if (t === 'stems') { requestAnimationFrame(renderStems); if (S.pro) aiStatus(); }
  if (t === 'keys') { analyzeKeys(); syncKeysControls(); }
  if (t === 'pad') renderPadPage();
  if (t === 'disk') { renderProjects(); renderCrate(); }
  if (t === 'midi') renderMidi();
  requestAnimationFrame(drawWave);
  prefsSoon();
}

export function initUiMode() {
  on('.pro-btn', 'click', () => setPro(!S.pro));
  on('.wide-btn', 'click', () => setWide(!S.wide));
  $$('.modes button').forEach((b) => b.addEventListener('click', () => setTab(b.dataset.tab)));
}
