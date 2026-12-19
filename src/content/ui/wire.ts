import { refreshGroove, renderGroove, toggleGroove } from '../groove';
import { redo, undo } from '../history';
import { DSP, FX, NPADS, PAD_DEF, VINTAGE, clone, makePattern } from '../config';
import { S, curPat } from '../state';
import { resumeAudio, updateFx } from '../engine';
import { addMark, autoGrab, grabLast, loadSample, normalizeSample, snapshot, toggleCapture } from '../capture';
import { process, processSoon } from '../process';
import { songOn, stopBeat, toggleBeat, touchPat } from '../sequencer';
import { cancelClicks } from '../voices';
import { clearPadRec, loadPadRecAsSample, syncPadRecClick, togglePadRec, togglePadRecPreview } from '../padrec';
import { setErasing } from '../live';
import { applyGroove, bpmFromSample, fitSampleToBpm, setBars, setBpm, tapTempo } from '../kit';
import { splitStems, toggleStemPreview, useStems } from '../stems';
import { generateKeys } from '../keys';
import { doExport } from '../export';
import { changed, exportProjectFile, importProjectFile, newProject, saveProject } from '../projects';
import { $, $$ } from './panel';
import { renderPadPage } from './knobs';
import { renderGrid, renderPatButtons, renderSong, showPosition } from './grid';
import { syncKeysControls, updateKeyDisplay } from './keys';
import { drawWave, snapMarkers } from './wave';
import { syncBeatControls, syncFxControls, syncPerform, syncSampleControls, toast, updateInfo, updateTransport } from './updaters';
import { playSelection } from './preview';

// ---------------- wire controls
export const on = (sel, ev, fn) => $(sel).addEventListener(ev, fn);
const equalChops = (n) => {
  if (!S.src) return toast('Sample something first.');
  snapshot();
  S.markers = snapMarkers(Array.from({ length: n - 1 }, (_, i) => (i + 1) / n));
  drawWave(); updateInfo(); renderPadPage(); changed();
};

export function initUiWire() {
  on('.capture', 'click', toggleCapture);
  on('.grab', 'click', grabLast);
  on('.auto-2b', 'click', () => autoGrab(2));
  on('.auto-4b', 'click', () => autoGrab(4));
  on('.mark-add', 'click', addMark);
  on('.norm', 'click', normalizeSample);
  on('.sreset', 'click', () => {
    snapshot();
    S.pitch = 0; S.speed = 100; S.link = true; S.reverse = false; S.filter = 100;
    S.rate = 100; S.bits = 16; S.hq = false; S.formant = false; S.formantShift = 0;
    S.sel = [0, 1]; S.wview = [0, 1];
    syncSampleControls(); drawWave(); process(); changed();
    toast('Sample edits reset. UNDO reverts.');
  });
  on('.recent', 'change', (e) => { const r = S.recent[+e.target.value]; e.target.value = ''; if (r) loadSample(r.src, r.name, { recent: false }); });
  on('.play', 'click', () => playSelection());
  on('.loopp', 'click', () => { S.loopPreview = !S.loopPreview; syncSampleControls(); if (S.preview) playSelection(true); });
  on('.rev', 'click', () => { S.reverse = !S.reverse; syncSampleControls(); processSoon(); });
  on('.vinyl', 'click', () => { S.link = !S.link; if (S.link) S.speed = Math.round(100 * Math.pow(2, S.pitch / 12) * 10) / 10; syncSampleControls(); processSoon(); });
  on('.hq', 'click', () => { S.hq = !S.hq; syncSampleControls(); processSoon(); });
  on('.fkeep', 'click', () => { S.formant = !S.formant; syncSampleControls(); processSoon(); });
  on('.formant-shift', 'input', (e) => { S.formantShift = +e.target.value; syncSampleControls(); processSoon(); });
  on('.formant-shift', 'dblclick', () => { S.formantShift = 0; syncSampleControls(); processSoon(); });
  on('.vintage', 'click', () => {
    const vi = VINTAGE.findIndex(([, r, b]) => Math.abs(r - S.rate) <= 1 && b === S.bits);
    const [, r, b] = VINTAGE[(vi + 1) % VINTAGE.length];
    S.rate = r; S.bits = b;
    syncSampleControls(); processSoon();
  });
  on('.crop', 'click', () => {
    if (!S.src) return;
    if (S.sel[0] <= 0 && S.sel[1] >= 1) return toast('Select a part first, then CROP to zoom in.');
    snapshot();
    const len = S.src[0].length;
    S.src = DSP.slice(S.src, S.sel[0] * len, S.sel[1] * len);
    S.srcVer++;
    S.sel = [0, 1]; S.peaks = null; S.wview = [0, 1];
    drawWave(); process(); changed();
  });
  on('.undo', 'click', undo);
  on('.h-undo', 'click', undo);
  on('.h-redo', 'click', redo);
  on('.pitch', 'input', (e) => { S.pitch = +e.target.value; if (S.link) S.speed = Math.round(100 * Math.pow(2, S.pitch / 12) * 10) / 10; syncSampleControls(); processSoon(); });
  on('.speed', 'input', (e) => { S.speed = +e.target.value; if (S.link) S.pitch = Math.round(12 * Math.log2(S.speed / 100) * 10) / 10; syncSampleControls(); processSoon(); });
  on('.filter', 'input', (e) => { S.filter = +e.target.value; syncSampleControls(); processSoon(); });
  on('.rate', 'input', (e) => { S.rate = +e.target.value; syncSampleControls(); processSoon(); });
  on('.bits', 'input', (e) => { S.bits = +e.target.value; syncSampleControls(); processSoon(); });
  ([['.pitch', () => { S.pitch = 0; if (S.link) S.speed = 100; }], ['.speed', () => { S.speed = 100; if (S.link) S.pitch = 0; }], ['.filter', () => { S.filter = 100; }], ['.rate', () => { S.rate = 100; }], ['.bits', () => { S.bits = 16; }]] as [string, () => void][])
    .forEach(([sel, fn]) => on(sel, 'dblclick', () => { fn(); syncSampleControls(); processSoon(); }));
  on('.chop-8', 'click', () => equalChops(8));
  on('.chop-16', 'click', () => equalChops(16));
  on('.chop-hit', 'click', () => {
    if (!S.src) return toast('Sample something first.');
    const len = S.src[0].length;
    const m = DSP.detectTransients(DSP.slice(S.src, S.sel[0] * len, S.sel[1] * len), S.sr, NPADS - 1);
    if (!m.length) return toast('No clear hits. Try ÷8 or double-click to place chops.');
    snapshot();
    S.markers = snapMarkers(m);
    drawWave(); updateInfo(); renderPadPage(); changed();
    toast(`Found ${m.length + 1} chops. Drag the dotted lines to fine-tune.`);
  });
  on('.chop-clr', 'click', () => { snapshot(); S.markers = []; drawWave(); updateInfo(); renderPadPage(); changed(); });
  $$('.bank').forEach((b) => b.addEventListener('click', () => { S.bank = b.dataset.bank; if (S.bank !== 'A') S.levels.on = false; syncPerform(); changed(); }));
  on('.lv', 'click', () => {
    S.levels.on = !S.levels.on;
    if (S.levels.on) { S.bank = 'A'; toast(`16 LEVELS: pad ${S.editPad + 1} spread over all pads by ${$('.lv-p').selectedOptions[0].textContent}.`); }
    syncPerform(); changed();
  });
  on('.lv-p', 'change', (e) => { S.levels.param = e.target.value; syncPerform(); changed(); });
  on('.nr', 'click', () => { S.nr.on = !S.nr.on; syncPerform(); changed(); });
  on('.nr-r', 'change', (e) => { S.nr.rate = +e.target.value; changed(); });
  on('.full-lv', 'click', () => { S.fullLevel = !S.fullLevel; syncPerform(); changed(); toast(S.fullLevel ? 'FULL LEVEL on: every pad hit plays at 100% velocity.' : 'FULL LEVEL off.'); });
  const holdEr = $('.hold-erase');
  holdEr.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    try { holdEr.setPointerCapture(e.pointerId); } catch (er) { /* noop */ }
    setErasing(true);
    if (!S.playing) toast('Press PLAY, then hold ERASE + any pad to wipe its hits in real time.');
  });
  ['pointerup', 'pointercancel', 'lostpointercapture'].forEach((t) => holdEr.addEventListener(t, () => setErasing(false)));
  on('.clr-rec', 'click', () => {
    const pat = curPat();
    if (!pat.events.length) return toast(`No recorded pad hits in pattern ${S.cur}.`);
    pat.events = []; touchPat(pat); renderGrid(); changed();
    toast(`Recorded pad hits cleared from pattern ${S.cur}. Ctrl+Z undoes.`);
  });
  on('.pad-rec', 'click', togglePadRec);
  on('.pad-rec-play', 'click', togglePadRecPreview);
  on('.pad-rec-load', 'click', loadPadRecAsSample);
  on('.pad-rec-clr', 'click', clearPadRec);
  on('.nv-p', 'change', (e) => { S.nv.param = e.target.value; syncPerform(); changed(); });
  on('.nv-val', 'input', (e) => { S.nv.val = +e.target.value; syncPerform(); });
  on('.nv-val', 'change', () => changed());
  on('.nv-val', 'dblclick', () => { S.nv.val = 0; syncPerform(); changed(); });

  // pad page
  $$('.pm').forEach((b) => b.addEventListener('click', () => { S.padParams[S.editPad].mode = b.dataset.mode; renderPadPage(); changed(); }));
  $$('.pc').forEach((b) => b.addEventListener('click', () => { S.padParams[S.editPad].choke = +b.dataset.choke; renderPadPage(); changed(); }));
  on('.player', 'change', (e) => { S.padParams[S.editPad].layer = +e.target.value; renderPadPage(); changed(); });
  on('.prev', 'click', () => { const P = S.padParams[S.editPad]; P.reverse = !P.reverse; renderPadPage(); changed(); });
  on('.pcopy', 'click', () => { const P = S.padParams[S.editPad]; S.padParams = S.padParams.map(() => ({ ...P })); renderPadPage(); changed(); toast(`Pad ${S.editPad + 1} settings copied to all pads.`); });
  on('.preset', 'click', () => { S.padParams[S.editPad] = { ...PAD_DEF }; renderPadPage(); changed(); });

  on('.split', 'click', splitStems);
  on('.stem-play', 'click', toggleStemPreview);
  on('.stem-use', 'click', useStems);
  on('.stem-exp', 'click', () => doExport('stems'));

  // transport
  on('.t-play', 'click', toggleBeat);
  on('.t-rec', 'click', () => {
    S.rec.armed = !S.rec.armed;
    if (S.rec.armed && S.playing) S.rec.take++;
    updateTransport();
    if (S.rec.armed) toast(S.playing ? 'Recording: play the pads.' : (S.loopSample ? 'REC armed (tip: turn LOOP SAMPLE off on BEAT to hear only your pads).' : 'REC armed. Press PLAY, then play the pads.'));
  });
  on('.t-tap', 'click', tapTempo);
  on('.t-bpm', 'change', (e) => { setBpm(+e.target.value); e.target.value = String(S.bpm); syncPadRecClick(); });
  on('.t-click', 'click', () => { S.click = !S.click; if (!S.click) cancelClicks(); updateTransport(); syncPadRecClick(); changed(); });
  on('.t-crate', 'change', (e) => { S.clickRate = +e.target.value || 4; syncPadRecClick(); changed(); });
  on('.t-cnt', 'click', () => { S.countIn = !S.countIn; updateTransport(); changed(); toast(S.countIn ? '1-bar COUNT-IN on when recording.' : 'COUNT-IN off.'); });
  on('.t-song', 'click', () => {
    S.song.on = !S.song.on;
    if (S.song.on && !S.song.chain.length) S.song.chain = [S.cur];
    updateTransport(); renderSong(); syncBeatControls();
    if (!S.playing) showPosition(null, -1);
    changed();
    if (S.playing) { stopBeat(); toggleBeat(); }
  });

  // beat page
  on('.swing', 'input', (e) => { S.swing = +e.target.value; syncBeatControls(); changed(); });
  on('.hum', 'input', (e) => { S.humanize = +e.target.value; syncBeatControls(); changed(); });
  $$('.patb').forEach((b) => b.addEventListener('click', () => {
    S.cur = b.dataset.pat;
    S.gridPage = 0;
    if (S.playing && !songOn()) S.queued = S.cur === S.playLetter ? null : S.cur;
    renderPatButtons(); renderGrid();
    if (!S.playing) showPosition(null, -1);
    changed();
  }));
  $$('.barsb').forEach((b) => b.addEventListener('click', () => setBars(+b.dataset.bars)));
  $$('.pageb').forEach((b) => b.addEventListener('click', () => { S.gridPage = +b.dataset.page; renderGrid(); }));
  on('.copyto', 'change', (e) => {
    const to = e.target.value;
    e.target.value = '';
    if (!to || to === S.cur) return;
    S.patterns[to] = clone(curPat());
    S.patterns[to].events.forEach((ev) => delete ev.recAt);
    toast(`Pattern ${S.cur} copied to ${to}.`);
    changed();
  });
  on('.recq', 'change', (e) => { S.rec.q = +e.target.value; changed(); });
  on('.undo-take', 'click', () => {
    const pat = curPat();
    const max = Math.max(-1, ...pat.events.map((e) => e.take || 0));
    if (max < 0) return toast('No recorded hits in this pattern.');
    pat.events = pat.events.filter((e) => (e.take || 0) !== max);
    touchPat(pat); renderGrid(); changed();
    toast('Last take removed.');
  });
  on('.erase', 'click', () => { const pat = curPat(); pat.events = []; touchPat(pat); renderGrid(); changed(); toast(`Recorded hits erased from pattern ${S.cur}.`); });
  on('.clear-pat', 'click', () => { const bars = curPat().bars; S.patterns[S.cur] = makePattern(); S.patterns[S.cur].bars = bars; S.patternEdited = true; renderGrid(); changed(); });
  on('.groove', 'click', () => applyGroove(S.kitId === 'custom' ? 'boombap' : S.kitId));
  on('.loops', 'click', () => {
    S.loopSample = !S.loopSample;
    if (S.loopSample && !S.src) toast('Sample something first. It will loop under the drums.');
    if (!S.loopSample && S.live.v.loop) { try { S.live.v.loop.stop(); } catch (er) { /* noop */ } S.live.v.loop = null; }
    syncBeatControls(); changed();
  });
  on('.bars', 'change', (e) => { S.loopBars = +e.target.value; changed(); });
  on('.fit', 'click', fitSampleToBpm);
  on('.match', 'click', () => { bpmFromSample(); refreshGroove(); renderGroove(); });
  on('.sgroove', 'click', () => toggleGroove());
  on('.dvol', 'input', (e) => { S.drumVol = +e.target.value; syncBeatControls(); changed(); });
  on('.svol', 'input', (e) => { S.sampleVol = +e.target.value; syncBeatControls(); changed(); });
  on('.kvol', 'input', (e) => { S.keysVol = +e.target.value; syncBeatControls(); changed(); });
  on('.cvol', 'input', (e) => { S.clickVol = +e.target.value; syncBeatControls(); changed(); });
  $$('.songadd').forEach((b) => b.addEventListener('click', () => { if (S.song.chain.length < 64) S.song.chain.push(b.dataset.pat); renderSong(); syncBeatControls(); changed(); }));
  on('.songdel', 'click', () => { S.song.chain.pop(); renderSong(); syncBeatControls(); changed(); });
  on('.songclr', 'click', () => { S.song.chain = []; renderSong(); syncBeatControls(); changed(); });

  // fx page
  $$('.rt').forEach((b) => b.addEventListener('click', () => { S.fx.route[b.dataset.route] = !S.fx.route[b.dataset.route]; syncFxControls(); updateFx(); changed(); }));
  $$('.sct').forEach((b) => b.addEventListener('click', () => { S.fx.side[b.dataset.sc] = !S.fx.side[b.dataset.sc]; syncFxControls(); changed(); }));
  $$('.fxon').forEach((b) => b.addEventListener('click', async () => { await resumeAudio(); const m = S.fx[b.dataset.mod]; m.on = !m.on; syncFxControls(); updateFx(); changed(); }));
  on('.fx-reset', 'click', () => { S.fx = clone(FX.DEFAULTS); syncFxControls(); updateFx(); changed(); });

  // keys page
  on('.key-sel', 'change', (e) => { S.keys.keyOverride = e.target.value; updateKeyDisplay(); changed(); });
  on('.style-sel', 'change', (e) => { S.keys.style = e.target.value; changed(); });
  on('.kbars', 'change', (e) => { S.keys.bars = +e.target.value; changed(); });
  $$('.src').forEach((b) => b.addEventListener('click', () => { S.keys.source = b.dataset.src; syncKeysControls(); changed(); }));
  $$('.lay').forEach((b) => b.addEventListener('click', () => { S.keys.layers[b.dataset.lay] = !S.keys.layers[b.dataset.lay]; syncKeysControls(); changed(); }));
  $$('.snd').forEach((s) => s.addEventListener('change', () => { S.keys.sounds[s.dataset.part] = s.value; changed(); }));
  on('.gen', 'click', generateKeys);
  on('.kplay', 'click', async () => {
    const wasPlaying = S.playing;
    if (!S.keys.result && !wasPlaying) await generateKeys();
    if (S.playing === wasPlaying) toggleBeat();
  });
  on('.kmidi', 'click', () => doExport('midi'));

  // disk page
  on('.psave', 'click', saveProject);
  on('.pnew', 'click', (e) => {
    const b = e.currentTarget;
    if (!b.dataset.sure) { b.dataset.sure = '1'; b.textContent = 'SURE?'; setTimeout(() => { delete b.dataset.sure; b.textContent = 'NEW'; }, 2500); return; }
    delete b.dataset.sure; b.textContent = 'NEW';
    newProject();
  });
  on('.pexp', 'click', exportProjectFile);
  on('.pimp', 'click', () => $('.proj-file').click());
  on('.proj-file', 'change', (e) => { if (e.target.files[0]) importProjectFile(e.target.files[0]); e.target.value = ''; });
  on('.proj-name', 'change', (e) => { S.projName = e.target.value.trim() || 'UNTITLED'; changed(); });
  on('.ebars', 'change', (e) => { S.exportBars = +e.target.value; changed(); });
  on('.efmt', 'change', (e) => { S.exportFormat = e.target.value; syncBeatControls(); changed(); });
  $$('.exp').forEach((b) => b.addEventListener('click', async () => {
    if (b.classList.contains('working')) return;
    b.classList.add('working');
    try { await doExport(b.dataset.exp); } finally { b.classList.remove('working'); }
  }));
}
