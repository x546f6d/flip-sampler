import { DISK, DR, MAXSTEPS, RECENT_BYTES, ROWS, UNDO_BYTES, audioBytes, prefs } from './config';
import { S } from './state';
import { resetCapture } from './engine';
import { loadMarks, loadSample } from './capture';
import { applyState, flushAutosave, renderAll } from './projects';
import { host } from './ui/panel';
import { connectMidi, midiPrefs, renderMidi } from './midi';
import { setPro, setTab, setWide } from './ui/mode';
import { setView } from './ui/window';
import { resetHistory } from './history';

let bootDone: () => void;
export const bootReady = new Promise<void>((r) => (bootDone = r));


export function initBoot() {

  // ---------------- boot
  (async () => {
    const p = await prefs.get();
    S.pos2 = p.pos || null;
    S.view = p.view || 'pill';
    S.tab = p.tab || 'sample';
    let meta = null;
    try { meta = await DISK.loadMeta(DISK.AUTOSAVE); } catch (e) { /* storage blocked */ }
    if (meta && meta.state) applyState(meta.state);
    else {
      const g = DR.parseGroove(DR.KITS[S.kitId].groove);
      ROWS.forEach((r) => (S.patterns.A.rows[r] = g[r].concat(new Array(MAXSTEPS - 16).fill(0))));
    }
    (document.body || document.documentElement).appendChild(host);
    renderAll();
    setPro(!!p.pro, true);
    setWide(!!p.wide, true);
    resetHistory();
    setTab(S.tab);
    if (!meta) S.audioLoaded = true; // nothing to restore
    setView(S.view); // audio + the "last 15 s" buffer start the first time FLIP is opened in this tab
    bootDone();
    loadMarks();
    const mp = await midiPrefs.get();
    ['padNotes', 'vel', 'mode', 'map', 'clock'].forEach((k) => { if (mp[k] != null) S.midi[k] = mp[k]; });
    S.midi.auto = !!mp.auto;
    renderMidi();
    if (mp.auto && S.view === 'open') connectMidi(true); // permission was given before: reconnect silently
    if (location.hostname === 'localhost') { window.__crate = S; window.__flip = { S, loadSample, audioBytes, UNDO_BYTES, RECENT_BYTES }; } // test hooks (local test page only)
    window.addEventListener('pagehide', flushAutosave);
    window.addEventListener('yt-navigate-finish', () => { resetCapture(); loadMarks(); });
    document.addEventListener('visibilitychange', () => { if (document.hidden) flushAutosave(); });
    document.addEventListener('play', () => { if (S.ctx && S.ctx.state !== 'running') S.ctx.resume().catch(() => {}); }, true);
  })();
}
