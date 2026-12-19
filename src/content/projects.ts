import { DISK, DR, DSP, FORMATS, FX, MAXSTEPS, NPADS, PAD_DEF, PATS, ROWS, clone, makePattern, prefs, slug } from './config';
import { S } from './state';
import { initAudio, resumeAudio, updateFx } from './engine';
import { loadSample } from './capture';
import { LANE_DEF, stopBeat } from './sequencer';
import { applyGroove } from './kit';
import { indexKeys } from './keys';
import { stopStemPreview } from './stems';
import { stopCratePreview } from './crate';
import { download, wavBytes } from './export';
import { $, escapeHtml } from './ui/panel';
import { renderPads } from './ui/pads';
import { renderPadPage } from './ui/knobs';
import { syncAllDragReady } from './ui/drag';
import { renderGrid, renderGridLabels, renderKitChips, renderMutes, renderPatButtons, renderSong } from './ui/grid';
import { renderStems } from './ui/stems';
import { renderChordStrip, syncKeysControls, updateKeyDisplay } from './ui/keys';
import { drawWave } from './ui/wave';
import { stopPreview } from './ui/preview';
import { syncBeatControls, syncFxControls, syncPerform, syncSampleControls, toast, updateInfo, updateTransport } from './ui/updaters';
import { renderMidi } from './midi';
import { noteChange, resetHistory } from './history';
import { renderGroove } from './groove';
import { perfKnob, renderPerfButtons } from './ui/perform';
import { stopPadRec, stopPadRecPreview, updatePadRecUI } from './padrec';

// ================================================================ projects (save / load / autosave)
export function snapshotState(): Record<string, any> {
  const R = S.keys.result;
  return {
    v: 3, name: S.projName, sampleName: S.name, bpm: S.bpm, swing: S.swing, humanize: S.humanize,
    kitId: S.kitId, labels: S.labels, patterns: S.patterns, cur: S.cur, song: S.song, padParams: S.padParams,
    sel: S.sel, markers: S.markers, pitch: S.pitch, speed: S.speed, link: S.link, reverse: S.reverse, filter: S.filter,
    rate: S.rate, bits: S.bits, loopSample: S.loopSample, loopBars: S.loopBars, drumVol: S.drumVol, sampleVol: S.sampleVol,
    keysVol: S.keysVol, clickVol: S.clickVol, fx: S.fx, mute: S.mute, solo: S.solo, snap: S.snap, exportBars: S.exportBars, exportFormat: S.exportFormat, patternEdited: S.patternEdited, bank: S.bank, levels: S.levels, nr: S.nr, fullLevel: S.fullLevel, nv: S.nv,
    rec: { q: S.rec.q }, click: S.click, clickRate: S.clickRate, countIn: S.countIn, grooveOn: S.grooveOn, groove: S.groove, hq: S.hq, formant: S.formant, formantShift: S.formantShift,
    keys: {
      style: S.keys.style, source: S.keys.source, bars: S.keys.bars, keyOverride: S.keys.keyOverride, layers: S.keys.layers,
      sounds: S.keys.sounds, tune: S.keys.tune, savedKey: S.keys.savedKey || null,
      result: R ? { bars: R.bars, chords: R.chords, events: R.events.map(({ frac, ...e }) => e), style: R.style, key: R.key, slotBeats: R.slotBeats, sounds: R.sounds, fromSample: R.fromSample } : null,
    },
  };
}
function snapshotAudio() {
  return {
    sr: S.sr,
    src: S.src ? S.src.map(DSP.toInt16) : null,
    kit: S.kitId === 'custom' ? S.kitBuffers.map((b) => ({ sr: b.sampleRate, ch: DSP.getChannels(b).map(DSP.toInt16) })) : null,
  };
}
export function applyState(st) {
  if (!st) return;
  const pick = ['bpm', 'swing', 'humanize', 'cur', 'sel', 'markers', 'pitch', 'speed', 'link', 'reverse', 'filter', 'rate', 'bits',
    'loopSample', 'loopBars', 'drumVol', 'sampleVol', 'keysVol', 'clickVol', 'exportBars', 'patternEdited', 'bank', 'click', 'clickRate', 'countIn', 'fullLevel', 'mute', 'solo', 'snap', 'grooveOn', 'groove', 'hq', 'formant', 'formantShift'];
  pick.forEach((k) => { if (st[k] !== undefined) S[k] = clone(st[k]); });
  if (st.nv) S.nv = { param: st.nv.param || 'off', val: Number(st.nv.val) || 0 };
  if (st.exportFormat !== undefined) S.exportFormat = FORMATS.formatInfo(st.exportFormat).id;
  S.projName = st.name || 'UNTITLED';
  S.name = st.sampleName || '';
  if (st.patterns) {
    PATS.forEach((p) => {
      const src = st.patterns[p];
      const pat = makePattern();
      if (src) {
        pat.bars = src.bars || 1;
        ROWS.forEach((r) => { if (src.rows && src.rows[r]) pat.rows[r] = src.rows[r].concat(new Array(MAXSTEPS).fill(0)).slice(0, MAXSTEPS); });
        if (src.chops) pat.chops = src.chops.concat(new Array(MAXSTEPS).fill(0)).slice(0, MAXSTEPS);
        pat.events = (src.events || []).map((e) => ({ ...e, recAt: undefined }));
        pat.swing = clone(src.swing || {});
        // step lanes, lengthened if the project was saved when patterns were shorter
        pat.lanes = {};
        Object.entries(src.lanes || {}).forEach(([r, l]: [string, any]) => {
          pat.lanes[r] = {};
          Object.entries(l).forEach(([name, a]: [string, number[]]) => { pat.lanes[r][name] = a.concat(new Array(MAXSTEPS).fill(LANE_DEF[name])).slice(0, MAXSTEPS); });
        });
      }
      S.patterns[p] = pat;
    });
  }
  if (st.song) S.song = clone(st.song);
  if (st.padParams) {
    S.padParams = Array.from({ length: NPADS }, (_, i) => ({ ...PAD_DEF, ...(st.padParams[i] || {}) }));
  }
  if (st.fx) S.fx = Object.fromEntries(Object.entries(clone(FX.DEFAULTS)).map(([k, v]: [string, any]) => [k, { ...v, ...(st.fx[k] || {}) }]));
  if (st.levels) S.levels = { ...S.levels, ...st.levels };
  if (st.nr) S.nr = { ...S.nr, ...st.nr };
  if (st.rec) S.rec.q = st.rec.q ?? S.rec.q;
  if (st.keys) {
    const k = st.keys;
    Object.assign(S.keys, {
      style: k.style, source: k.source, bars: k.bars, keyOverride: k.keyOverride || 'auto',
      layers: clone(k.layers), sounds: clone(k.sounds), tune: k.tune || 0, savedKey: k.savedKey ? clone(k.savedKey) : null,
    });
    S.keys.result = k.result ? indexKeys(clone(k.result)) : null;
    S.keys.analysis = null; S.keys.analysisFor = null;
  }
  if (st.kitId && st.kitId !== 'custom') {
    const kid = DR.KITS[st.kitId] ? st.kitId : 'boombap';
    S.kitId = kid; S.labels = DR.KITS[kid].labels.slice();
  } else if (st.kitId === 'custom') { S.kitId = 'custom'; S.labels = Array.isArray(st.labels) ? st.labels.slice() : S.labels.slice(); }
  S.gridPage = 0;
}
async function applyAudio(a) {
  initAudio();
  const audio = a || { src: null, kit: null };
  const conv = (arrs, sr) => { let ch = arrs.map(DSP.fromInt16); if (sr && sr !== S.sr) ch = DSP.resample(ch, sr / S.sr); return ch; };
  if (audio.kit && audio.kit.length) {
    const fallback = await DR.loadKit(S.ctx, 'boombap');
    S.kitBuffers = ROWS.map((_, i) => (audio.kit[i] ? DSP.makeBuffer(S.ctx, conv(audio.kit[i].ch, audio.kit[i].sr), S.sr) : fallback[i]));
    S.kitId = 'custom';
    S.kitVer++;
  } else if (S.kitId === 'custom') {
    S.kitId = 'boombap';
    S.labels = DR.KITS.boombap.labels.slice();
    S.kitBuffers = await DR.loadKit(S.ctx, 'boombap');
    S.kitVer++;
  } else {
    S.kitBuffers = await DR.loadKit(S.ctx, S.kitId);
  }
  if (audio.src) {
    const keep = { sel: S.sel.slice(), markers: S.markers.slice() };
    S.src = null; S.procBuf = null; S.procRev = null;
    loadSample(conv(audio.src, audio.sr), S.name || 'Sample', { recent: true, undoable: false, quiet: true, keepSel: keep });
  } else {
    S.src = null; S.procBuf = null; S.procRev = null; S.peaks = null;
    $('.lcd-empty').hidden = false;
    drawWave();
  }
}
export function renderAll() {
  renderMutes(); renderMidi(); perfKnob.render(); renderPerfButtons(); $('.snap').classList.toggle('on', S.snap);
  renderKitChips(); renderGridLabels(); renderPatButtons(); renderGrid(); renderPads(); renderPadPage(); renderSong();
  syncSampleControls(); syncBeatControls(); syncFxControls(); syncKeysControls(); syncPerform(); updateTransport(); updatePadRecUI(); renderStems();
  renderChordStrip(); updateKeyDisplay(); updateInfo(); drawWave(); renderGroove();
  $('.proj-name').value = S.projName;
  updateFx();
}
let autoTimer = 0;
let saving = 0;
let saveAgain = false;
let restoringSession = false;
let sessionGen = 0;
// the LCD shows SAVING while a change isn't in the browser's storage yet (closing the tab then would lose it)
function showSave() {
  const el = $('.lcd-save');
  if (!el) return;
  const dirty = !!(autoTimer || saving);
  el.textContent = dirty ? 'SAVING' : '';
  el.title = dirty ? 'Not saved in this browser yet' : '';
}
export function changed() {
  S.editVer++;
  syncAllDragReady();
  noteChange();
  clearTimeout(autoTimer);
  autoTimer = setTimeout(() => { autoTimer = 0; autosave(); }, 1500);
  showSave();
  prefsSoon();
}
// closing the tab (or switching away) inside the 3 s wait: save now instead of losing the last change
export function flushAutosave() {
  if (prefTimer) { clearTimeout(prefTimer); savePrefs(); }
  if (!autoTimer) return;
  clearTimeout(autoTimer);
  autoTimer = 0;
  autosave();
}
async function autosave() {
  if (!S.audioLoaded) { showSave(); return; } // never overwrite a session we haven't restored yet
  if (saving > 0) { saveAgain = true; return; }
  saving++; showSave();
  try {
    const sv = S.srcVer, kv = S.kitVer;
    const needAudio = S.savedAudioVer !== sv || S.savedKitVer !== kv;
    await DISK.save(DISK.AUTOSAVE, { name: S.projName, saved: Date.now(), bpm: S.bpm, state: snapshotState() }, needAudio ? snapshotAudio() : undefined);
    if (needAudio) { S.savedAudioVer = sv; S.savedKitVer = kv; }
  } catch (e) { console.warn('[FLIP] autosave failed', e); }
  finally {
    saving--;
    if (saveAgain) { saveAgain = false; autosave(); }
    else showSave();
  }
}
export async function restoreSession() {
  if (S.audioLoaded || restoringSession) return;
  restoringSession = true;
  const gen = sessionGen;
  try {
    const a = await DISK.loadAudio(DISK.AUTOSAVE);
    if (gen !== sessionGen) return;
    if (a && (a.src || a.kit)) { await applyAudio(a); if (gen !== sessionGen) return; renderAll(); if (a.src) toast('Last session restored.'); }
    clearTimeout(autoTimer); autoTimer = 0; showSave();
    resetHistory();
    S.savedAudioVer = S.srcVer; S.savedKitVer = S.kitVer;
    S.audioLoaded = true;
  } catch (e) { console.warn('[FLIP] restore failed', e); }
  finally { restoringSession = false; }
}
export async function saveProject() {
  const name = ($('.proj-name').value || 'UNTITLED').trim().slice(0, 40) || 'UNTITLED';
  S.projName = name;
  try {
    await DISK.save('p:' + name, { name, saved: Date.now(), bpm: S.bpm, state: snapshotState() }, snapshotAudio());
    toast(`Saved “${name}”.`);
    renderProjects(); changed();
  } catch (e) { toast('Save failed: ' + e.message); }
}
async function loadProject(key) {
  try {
    const m = await DISK.loadMeta(key);
    const a = await DISK.loadAudio(key);
    if (!m) return toast('Project not found.');
    sessionGen++; S.audioLoaded = true;
    if (S.playing) stopBeat();
    stopPreview(); stopStemPreview(); stopCratePreview();
    S.wview = [0, 1];
    const wasCustom = S.kitId === 'custom';
    applyState(m.state);
    if (wasCustom && !(a && a.kit && a.kit.length)) S.kitVer++;
    await applyAudio(a);
    if (!a || !a.src) S.srcVer++;
    renderAll(); changed(); resetHistory();
    toast(`Loaded “${m.name}”.`);
  } catch (e) { toast('Load failed: ' + e.message); }
}
export async function newProject() {
  sessionGen++; S.audioLoaded = true;
  if (S.playing) stopBeat();
  stopPadRec(); stopPadRecPreview(); S.padRec.buf = null; S.padRec.ch = null; S.padRec.ver++;
  stopPreview(); stopStemPreview(); stopCratePreview();
  S.wview = [0, 1];
  const wasCustom = S.kitId === 'custom';
  applyState({
    name: 'UNTITLED', sampleName: '', bpm: 90, swing: 58, humanize: 3, cur: 'A', sel: [0, 1], markers: [], pitch: 0, speed: 100, link: true,
    reverse: false, filter: 100, rate: 100, bits: 16, hq: false, formant: false, formantShift: 0, grooveOn: false, groove: null, loopSample: false, loopBars: 2, patternEdited: false,
    mute: {}, solo: {}, drumVol: 0.9, sampleVol: 0.9, keysVol: 0.8,
    patterns: {}, song: { on: false, chain: ['A'] }, padParams: Array.from({ length: NPADS }, () => ({ ...PAD_DEF })), fx: clone(FX.DEFAULTS),
    keys: { style: 'auto', source: 'sample', bars: 4, keyOverride: 'auto', layers: { chords: true, melody: true, bass: false }, sounds: { chords: 'auto', melody: 'auto' }, result: null },
    kitId: S.kitId === 'custom' ? 'boombap' : S.kitId,
  });
  if (wasCustom) S.kitVer++;
  S.src = null; S.procBuf = null; S.procRev = null; S.srcVer++;
  applyGroove(S.kitId, false);
  await applyAudio({ src: null });
  renderAll(); changed(); resetHistory();
  toast('New project. Your saved projects are still in the list.');
}
export async function exportProjectFile() {
  const files = [{ name: 'project.json', data: new TextEncoder().encode(JSON.stringify({ name: S.projName, saved: Date.now(), state: snapshotState() })) }];
  if (S.src) files.push({ name: 'sample.wav', data: wavBytes(S.src) });
  if (S.kitId === 'custom') S.kitBuffers.forEach((b, i) => files.push({ name: `kit_${i}.wav`, data: DSP.encodeWav(DSP.getChannels(b), b.sampleRate) }));
  download(DSP.makeZip(files), `${slug(S.projName)}_flip_project.zip`);
  toast('Project file exported. Import it on any computer with FLIP.');
}
export async function importProjectFile(file) {
  try {
    await resumeAudio();
    const z = DSP.readZip(new Uint8Array(await file.arrayBuffer()));
    if (!z['project.json']) return toast('That isn’t a FLIP project file.');
    const m = JSON.parse(new TextDecoder().decode(z['project.json']));
    const dec = async (bytes) => DSP.getChannels(await S.ctx.decodeAudioData(bytes.slice().buffer));
    // Decode all audio before mutating state so a corrupt WAV never leaves S half-replaced
    const kitFiles = Object.keys(z).filter((n) => /^kit_\d+\.wav$/.test(n)).sort();
    const decodedKit: Record<number, AudioBuffer> = {};
    for (const n of kitFiles) decodedKit[+n.match(/\d+/)[0]] = DSP.makeBuffer(S.ctx, await dec(z[n]), S.sr);
    const decodedSample = z['sample.wav'] ? await dec(z['sample.wav']) : null;
    sessionGen++; S.audioLoaded = true;
    if (S.playing) stopBeat();
    stopPreview(); stopStemPreview(); stopCratePreview();
    S.wview = [0, 1];
    const wasCustom = S.kitId === 'custom';
    applyState(m.state);
    if (kitFiles.length) {
      const fallback = await DR.loadKit(S.ctx, 'boombap');
      S.kitBuffers = ROWS.map((_, i) => decodedKit[i] || fallback[i]);
      S.kitId = 'custom';
      S.kitVer++;
    } else {
      const kid = S.kitId === 'custom' ? 'boombap' : S.kitId;
      S.kitId = kid;
      S.kitBuffers = await DR.loadKit(S.ctx, kid);
      if (wasCustom) S.kitVer++;
    }
    if (decodedSample) {
      const keep = { sel: S.sel.slice(), markers: S.markers.slice() };
      S.src = null; S.procBuf = null; S.procRev = null;
      loadSample(decodedSample, S.name || 'Sample', { undoable: false, quiet: true, keepSel: keep });
    } else {
      S.src = null; S.procBuf = null; S.procRev = null; S.peaks = null; S.srcVer++;
      $('.lcd-empty').hidden = false;
    }
    renderAll(); changed(); resetHistory();
    toast(`Imported “${m.name}”. Press SAVE to keep it in this browser.`);
  } catch (e) { toast('Import failed: ' + e.message); }
}
let projRenderSeq = 0;
export async function renderProjects() {
  const seq = ++projRenderSeq;
  const el = $('.projlist');
  let list = [];
  try { list = await DISK.list(); } catch (e) { if (seq === projRenderSeq) el.innerHTML = '<div class="empty">STORAGE NOT AVAILABLE</div>'; return; }
  if (seq !== projRenderSeq) return;
  if (!list.length) { el.innerHTML = '<div class="empty">NO PROJECTS YET</div>'; return; }
  el.innerHTML = '';
  list.forEach((p) => {
    const it = document.createElement('div');
    it.className = 'it';
    const auto = p.key === DISK.AUTOSAVE;
    const when = p.saved ? new Date(p.saved).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';
    it.innerHTML = `<span>${auto ? 'LAST SESSION (AUTO)' : escapeHtml(p.name)}</span><small>${escapeHtml(when)}</small>`;
    const ld = document.createElement('button');
    ld.className = 'k';
    ld.textContent = 'LOAD';
    ld.addEventListener('click', () => loadProject(p.key));
    it.appendChild(ld);
    if (!auto) {
      const del = document.createElement('button');
      del.className = 'k';
      // the list can redraw (autosave) between the two clicks, so the pending delete lives outside it
      const sure = pendingDel.key === p.key && Date.now() < pendingDel.until;
      del.textContent = sure ? 'SURE?' : 'DEL';
      del.addEventListener('click', async () => {
        if (!(pendingDel.key === p.key && Date.now() < pendingDel.until)) {
          pendingDel = { key: p.key, until: Date.now() + 2500 };
          del.textContent = 'SURE?';
          setTimeout(() => { if (del.isConnected && pendingDel.key === p.key && Date.now() >= pendingDel.until) del.textContent = 'DEL'; }, 2600);
          return;
        }
        pendingDel = { key: null, until: 0 };
        await DISK.remove(p.key);
        toast(`Deleted “${p.name}”.`);
        renderProjects();
      });
      it.appendChild(del);
    }
    el.appendChild(it);
  });
}
let pendingDel = { key: null, until: 0 };
let prefTimer = 0;
const savePrefs = () => { prefTimer = 0; prefs.set({ pos: S.pos2, view: S.view, tab: S.tab, pro: S.pro, wide: S.wide }); };
export function prefsSoon() {
  clearTimeout(prefTimer);
  prefTimer = setTimeout(savePrefs, 400);
}
