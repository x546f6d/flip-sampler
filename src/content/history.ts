// Undo / redo for every edit: the sample, chops, pads, patterns, song, FX, keys, tempo.
// Each entry is the project state as JSON (small) plus a reference to the sample's audio (shared,
// never copied). Edits are noticed through changed(), and quick runs of changes (dragging a knob,
// painting steps) are merged into one entry.
import { UNDO_BYTES, audioBytes } from './config';
import { S } from './state';
import { loadKit } from './kit';
import { liveMuteChanged } from './live';
import { process } from './process';
import { applyState, changed, renderAll, snapshotState } from './projects';
import { $ } from './ui/panel';
import { stopPreview } from './ui/preview';
import { drawWave } from './ui/wave';
import { toast } from './ui/updaters';

interface Entry { state: string; parts: Record<string, string>; src: Float32Array[] | null; kit: AudioBuffer[] | null }

const MERGE_MS = 450; // changes closer together than this become one undo step
const MAX_STEPS = 200;
// what counts as an edit; the rest (which pattern is shown, pad bank, metronome...) is just navigation
const SKIP = ['cur', 'bank', 'click', 'countIn', 'fullLevel', 'nv', 'snap', 'levels', 'nr', 'rec', 'v', 'exportFormat'];
const SOUND = ['sel', 'pitch', 'speed', 'link', 'reverse', 'filter', 'rate', 'bits', 'hq', 'formant', 'formantShift'];

let base: Entry | null = null; // the state as of the last undo step
let seen: Entry | null = null; // the state as of the last change we were told about
let pendingKeys: Set<string> | null = null; // what the open undo step has changed so far
let timer: ReturnType<typeof setTimeout> | null = null;
let restoring = false;

// cache counters and live-only fields aren't part of an edit
const replacer = (k: string, v: unknown) => (k === '_ver' || k === 'recAt' ? undefined : v);
function take(): Entry {
  const st = snapshotState();
  SKIP.forEach((k) => delete st[k]);
  const parts: Record<string, string> = {};
  const entries: string[] = [];
  for (const k of Object.keys(st)) {
    const v = JSON.stringify(st[k], replacer);
    if (v !== undefined) { parts[k] = v; entries.push(`${JSON.stringify(k)}:${v}`); }
  }
  return { state: `{${entries.join(',')}}`, parts, src: S.src, kit: S.kitId === 'custom' ? S.kitBuffers : null };
}
const same = (a: Entry, b: Entry) => a.state === b.state && a.src === b.src && a.kit === b.kit;
function changedKeys(a: Entry, b: Entry) {
  const ks = Object.keys({ ...a.parts, ...b.parts }).filter((k) => a.parts[k] !== b.parts[k]);
  if (a.src !== b.src) ks.push('#audio');
  if (a.kit !== b.kit) ks.push('#kit');
  return ks;
}

function trim() {
  while (S.undo.length > MAX_STEPS) S.undo.shift();
  // audio kept alive by undo / redo stays under the memory cap (the current sample doesn't count)
  while (S.undo.length > 1 && audioBytes([...S.undo, ...S.redo].filter((e) => e.src !== S.src)) > UNDO_BYTES) S.undo.shift();
}
// close the open undo step at state e
function commitTo(e: Entry) {
  pendingKeys = null;
  if (!base) { base = e; return; }
  if (same(e, base)) return;
  S.undo.push(base);
  S.redo = [];
  base = e;
  trim();
  renderHistory();
}
function commit() {
  if (timer) { clearTimeout(timer); timer = null; }
  if (restoring) return;
  const cur = take();
  commitTo(cur);
  seen = cur;
}

/** something changed: record it once the edit settles. A change to something else starts a new step. */
export function noteChange() {
  if (restoring) return;
  const cur = take();
  const prev = seen || base;
  if (!prev) { base = seen = cur; return; }
  if (same(cur, prev)) return;
  const ks = changedKeys(prev, cur);
  if (pendingKeys && !ks.every((k) => pendingKeys.has(k))) commitTo(prev);
  if (!pendingKeys) pendingKeys = new Set();
  ks.forEach((k) => pendingKeys.add(k));
  seen = cur;
  if (timer) clearTimeout(timer);
  timer = setTimeout(commit, MERGE_MS);
}
/** a separate edit is about to start: close the current undo step first */
export function checkpoint() { commit(); }
/** start over (new project, loaded project, restored session) */
export function resetHistory() {
  if (timer) { clearTimeout(timer); timer = null; }
  S.undo = []; S.redo = [];
  pendingKeys = null;
  base = seen = take();
  renderHistory();
}

function restore(e: Entry) {
  restoring = true;
  stopPreview();
  const st = JSON.parse(e.state);
  const kit = S.kitId;
  applyState(st);
  if (S.kitId === 'custom' && e.kit) { if (S.kitBuffers !== e.kit) { S.kitBuffers = e.kit; S.kitVer++; } }
  else if (S.kitId !== kit) loadKit(S.kitId, { keepPattern: true, quiet: true });
  const newSrc = e.src !== S.src;
  if (newSrc) { S.src = e.src; S.srcVer++; S.peaks = null; S.wview = [0, 1]; }
  if (!S.src) { S.procBuf = null; S.procRev = null; }
  $('.lcd-empty').hidden = !!S.src;
  renderAll();
  liveMuteChanged();
  if (!S.src) drawWave();
  else if (newSrc || SOUND.some((k) => base.parts[k] !== e.parts[k])) process();
  changed(); // bump editVer + schedule autosave while noteChange() stays suppressed
  restoring = false;
  base = seen = take(); // as loaded (loading tidies a few things up)
  pendingKeys = null;
  renderHistory();
}
export function undo() {
  commit();
  const e = S.undo.pop();
  if (!e) return toast('Nothing to undo.');
  S.redo.push(base);
  restore(e);
  toast('Undone.');
}
export function redo() {
  commit();
  const e = S.redo.pop();
  if (!e) return toast('Nothing to redo.');
  S.undo.push(base);
  restore(e);
  toast('Redone.');
}
export function renderHistory() {
  const u = $('.h-undo'), r = $('.h-redo');
  if (!u) return;
  u.disabled = !S.undo.length;
  r.disabled = !S.redo.length;
}
