// Drag into your DAW: chips you drag straight onto a track in FL Studio, Ableton, Logic... (Chrome, Edge
// and Brave turn a "DownloadURL" drag into a real file). The file has to exist when the drag starts,
// so it's rendered as soon as the pointer comes near the chip and kept until something changes.
import { STEMS } from '../config';
import { S } from '../state';
import { download, renderFile } from '../export';

type Maker = () => Promise<{ data: BlobPart; name: string; type: string } | null>;
import { padBounds, padRegion } from '../voices';
import { $, $$ } from './panel';
import { lcdMsg } from './updaters';

interface Ready { key: string; url: string; blob: Blob; name: string; type: string }
const cache = new Map<string, Ready>(); // chip id -> rendered file
const busy = new Map<string, Promise<Ready | null>>();
let stemRef: any = null;
let stemVer = 0;
function stemStamp() {
  if (S.stems.result !== stemRef) { stemRef = S.stems.result; stemVer++; }
  return stemVer;
}
const stamp = (id: string) => (
  id.startsWith('crate')
    ? `${id}|${S.exportFormat}`
    : id === 'padrec'
      ? `padrec|${S.padRec.ver}|${S.exportFormat}`
      : id.startsWith('stem-')
        ? `${id}|${stemStamp()}|${S.exportFormat}`
        : id === 'editpad'
          ? `${id}|${S.editPad}|${S.editVer}|${S.srcVer}|${S.exportFormat}`
          : `${id}|${S.editVer}|${S.srcVer}|${S.kitVer}|${S.exportFormat}`
);

function syncReady(id: string) {
  const key = stamp(id);
  const have = cache.get(id);
  const ok = !!(have && have.key === key);
  const warm = busy.has(key);
  $$(`[data-drag="${id}"]`).forEach((b) => {
    b.classList.toggle('ready', ok);
    b.classList.toggle('warming', !ok && warm);
  });
}
export function syncAllDragReady() {
  $$('.dchip[data-drag]').forEach((b) => syncReady(b.dataset.drag));
}

function prepare(id: string, make: Maker): Promise<Ready | null> {
  const key = stamp(id);
  const have = cache.get(id);
  if (have && have.key === key) { syncReady(id); return Promise.resolve(have); }
  if (busy.has(key)) { syncReady(id); return busy.get(key); }
  const job = make().then((f) => {
    busy.delete(key);
    if (!f || stamp(id) !== key) { syncReady(id); return null; }
    const old = cache.get(id);
    if (old) setTimeout(() => URL.revokeObjectURL(old.url), 60000); // a drop may still be reading it
    const blob = new Blob([f.data as BlobPart], { type: f.type });
    const r = { key, url: URL.createObjectURL(blob), blob, name: f.name, type: f.type };
    cache.set(id, r);
    syncReady(id);
    return r;
  }).catch((e) => { busy.delete(key); syncReady(id); console.warn('[FLIP] drag render failed', e); return null; });
  busy.set(key, job);
  syncReady(id);
  return job;
}

/** a chip you drag into a DAW (or click to download); make() renders its file */
export function dragChip(label: string, id: string, make: Maker, title = '', empty = 'SAMPLE SOMETHING FIRST.') {
  const b = document.createElement('button');
  b.className = 'k xs dchip';
  b.textContent = label;
  b.draggable = true;
  b.title = title || `Drag ${label} into your DAW, or click to download it`;
  b.dataset.drag = id;
  const have = cache.get(id);
  if (have && have.key === stamp(id)) b.classList.add('ready');
  const warm = () => { prepare(id, make); };
  b.addEventListener('pointerenter', warm);
  b.addEventListener('focus', warm);
  b.addEventListener('pointerdown', warm);
  b.addEventListener('dragstart', (e) => {
    const r = cache.get(id);
    if (!r || r.key !== stamp(id)) {
      b.classList.remove('ready');
      e.preventDefault();
      warm();
      lcdMsg('GETTING IT READY… DRAG AGAIN IN A MOMENT.');
      return;
    }
    e.dataTransfer.effectAllowed = 'copy';
    e.dataTransfer.setData('DownloadURL', `${r.type}:${r.name}:${r.url}`);
    e.dataTransfer.setData('text/uri-list', r.url);
    e.dataTransfer.setData('text/plain', r.name);
  });
  b.addEventListener('click', async () => {
    if (b.classList.contains('working')) return;
    b.classList.add('working');
    try {
      const r = await prepare(id, make);
      if (!r) return lcdMsg(empty);
      download(r.blob, r.name);
    } finally {
      b.classList.remove('working');
    }
  });
  return b;
}

const emptyMsg = (kind: string) =>
  kind === 'keys' || kind === 'midi' ? 'GENERATE KEYS FIRST.'
    : kind === 'stem' ? 'SPLIT STEMS FIRST.'
      : kind === 'padrec' ? 'PRESS REC PADS FIRST.'
        : kind === 'beat' || kind === 'drums' ? 'ADD A STEP OR SAMPLE FIRST.'
          : 'SAMPLE SOMETHING FIRST.';
const chip = (label: string, id: string, kind: string, i = 0, title = '') =>
  dragChip(label, id, () => renderFile(kind, i), title, emptyMsg(kind));

let shown = '';
export function renderDragChips() {
  const el = $('.drag-sample');
  if (!el) return;
  const n = S.procBuf ? padBounds().length - 1 : 0;
  for (const id of [...cache.keys()]) {
    if (/^pad(\d+)$/.test(id) && +id.slice(3) >= n) {
      const old = cache.get(id);
      if (old) setTimeout(() => URL.revokeObjectURL(old.url), 60000);
      cache.delete(id);
    }
  }
  const sig = `${!!S.procBuf}|${padBounds().length}`;
  if (sig === shown) return; // keep the chips (and a drag in progress) when nothing about them changed
  shown = sig;
  el.innerHTML = '';
  if (!S.procBuf) { el.innerHTML = '<small class="note">SAMPLE SOMETHING FIRST</small>'; return; }
  el.appendChild(chip('SAMPLE', 'sample', 'sample', 0, 'Drag the sample (pitch, speed, crunch, FX) straight into your DAW'));
  for (let i = 0; i < n; i++) el.appendChild(chip(String(i + 1), 'pad' + i, 'pad', i, `Drag pad ${i + 1} as it sounds straight into your DAW`));
}

let shownPadRec = '';
export function renderPadRecDragChip() {
  const el = $('.padrec-drag');
  if (!el) return;
  const has = !!S.padRec.ch;
  const sig = `${has}|${S.padRec.ver}`;
  if (sig === shownPadRec) return;
  shownPadRec = sig;
  el.innerHTML = '';
  if (has) {
    el.appendChild(chip('PAD REC', 'padrec', 'padrec', 0, 'Drag your live pad audio recording straight into your DAW, or click to download'));
  }
  el.appendChild(chip('BEAT', 'beat-deck', 'beat', 0, 'Drag your full beat (recorded pads + drums) straight into your DAW, or click to download'));
}

let shownPad = '';
export function renderPadDragChip() {
  const el = $('.drag-pad');
  if (!el) return;
  const ok = !!(S.procBuf && padRegion(S.editPad));
  const sig = `${ok}|${S.editPad}`;
  if (sig === shownPad) return;
  shownPad = sig;
  el.innerHTML = '';
  if (!ok) { el.innerHTML = '<small class="note">SELECT A PAD WITH A CHOP</small>'; return; }
  el.appendChild(chip(`PAD ${String(S.editPad + 1).padStart(2, '0')}`, 'editpad', 'pad', S.editPad, `Drag pad ${S.editPad + 1} straight into your DAW`));
}

let shownStems = '';
export function renderStemDragChips() {
  const el = $('.drag-stems');
  if (!el) return;
  const sv = stemStamp();
  const sig = `${!!S.stems.result}|${sv}`;
  if (sig === shownStems) return;
  shownStems = sig;
  el.innerHTML = '';
  if (!S.stems.result) { el.innerHTML = '<small class="note">SPLIT FIRST</small>'; return; }
  STEMS.NAMES.forEach((n, i) => {
    el.appendChild(chip(n.toUpperCase(), 'stem-' + n, 'stem', i, `Drag ${n} stem straight into your DAW`));
  });
}

export function initUiDrag() {
  const beat = $('.drag-beat');
  beat.appendChild(chip('BEAT', 'beat', 'beat'));
  beat.appendChild(chip('DRUMS', 'drums', 'drums'));
  const keys = chip('KEYS', 'keys', 'keys');
  const midi = chip('KEYS MIDI', 'midi', 'midi');
  keys.classList.add('pro'); midi.classList.add('pro');
  beat.appendChild(keys); beat.appendChild(midi);
  const kwrap = $('.drag-keys');
  if (kwrap) {
    kwrap.appendChild(chip('KEYS', 'k-keys', 'keys', 0, 'Drag generated keys audio straight into your DAW'));
    kwrap.appendChild(chip('KEYS MIDI', 'k-midi', 'midi', 0, 'Drag generated keys MIDI straight into your DAW'));
  }
  renderDragChips();
  renderPadDragChip();
  renderStemDragChips();
}
