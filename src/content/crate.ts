// The crate: a sample library that lives across projects (in this browser). Keep a selection or a pad
// as it sounds, tag it, and later load it as the sample, put it on a drum row, or drag it into a DAW.
import { DISK, DR, DSP, FORMATS, ROWS, fmt, slug } from './config';
import type { CrateItem } from '../lib/disk';
import { S } from './state';
import { resumeAudio } from './engine';
import { loadSample, snapshot } from './capture';
import { renderPad } from './export';
import { padRegion, playBuf } from './voices';
import { changed } from './projects';
import { $, $$, escapeHtml } from './ui/panel';
import { dragChip } from './ui/drag';
import { renderPads } from './ui/pads';
import { renderGridLabels, renderKitChips } from './ui/grid';
import { toast } from './ui/updaters';

export const TAGS = ['drums', 'bass', 'keys', 'vocal', 'fx', 'loop'];
let filter = 'all';

// a first guess at the tag, from the name or the length (easy to change in the list)
function guessTag(name: string, dur: number) {
  const n = name.toLowerCase();
  if (/vocal|vox|voice/.test(n)) return 'vocal';
  if (/bass/.test(n)) return 'bass';
  if (/drum|kick|snare|hat|perc/.test(n)) return 'drums';
  if (/keys|piano|chord|music/.test(n)) return 'keys';
  return dur > 1.5 ? 'loop' : '';
}
async function add(ch: Float32Array[], name: string) {
  const dur = ch[0].length / S.sr;
  const item: CrateItem = { id: `c${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, name: name.slice(0, 48), tag: guessTag(name, dur), dur, added: Date.now() };
  try {
    await DISK.crateAdd(item, { sr: S.sr, ch: ch.map(DSP.toInt16) });
    toast(`“${item.name}” is in your crate (DISK page).`);
    renderCrate();
  } catch (e) { toast('Couldn’t save to the crate: ' + e.message); }
}
export async function addSelection() {
  if (!S.procBuf) return toast('Sample something first.');
  await add(DSP.getChannels(S.procBuf), S.name || 'Sample');
}
export async function addPad() {
  if (!S.procBuf) return toast('Sample something first.');
  if (!padRegion(S.editPad)) return toast('This pad has no chop.');
  await add(await renderPad(S.editPad), `${S.name || 'Sample'} pad ${S.editPad + 1}`);
}
async function audioOf(it: CrateItem) {
  const a = await DISK.crateAudio(it.id);
  if (!a) throw new Error('missing audio');
  let ch = a.ch.map(DSP.fromInt16);
  if (a.sr !== S.sr) ch = DSP.resample(ch, a.sr / S.sr);
  return ch;
}
let previewNode: AudioBufferSourceNode | null = null;
let previewId = '';
export function stopCratePreview() {
  if (previewNode) { try { previewNode.stop(); } catch (e) { /* noop */ } previewNode = null; }
  previewId = '';
}
async function preview(it: CrateItem) {
  if (previewId === it.id && previewNode) { stopCratePreview(); return; }
  stopCratePreview();
  await resumeAudio();
  const node = playBuf(S.ctx, DSP.makeBuffer(S.ctx, await audioOf(it), S.sr), S.mix.sampleBus, S.ctx.currentTime + 0.01);
  previewNode = node;
  previewId = it.id;
  node.onended = () => { if (previewNode === node) { previewNode = null; previewId = ''; } };
}
async function toRow(it: CrateItem, ri: number) {
  await resumeAudio();
  if (!S.kitBuffers.length) S.kitBuffers = await DR.loadKit(S.ctx, S.kitId === 'custom' ? 'boombap' : S.kitId);
  snapshot();
  S.kitBuffers = S.kitBuffers.slice();
  S.kitBuffers[ri] = DSP.makeBuffer(S.ctx, await audioOf(it), S.sr);
  S.labels = S.labels.slice();
  S.labels[ri] = it.name.slice(0, 9);
  S.kitId = 'custom'; S.kitVer++;
  renderKitChips(); renderGridLabels(); renderPads(); changed();
  toast(`“${it.name}” is now the ${ROWS[ri]}.`);
}

let crateRenderSeq = 0;
export async function renderCrate() {
  const seq = ++crateRenderSeq;
  const list = $('.cratelist');
  if (!list) return;
  let items: CrateItem[] = [];
  try { items = await DISK.crateList(); } catch (e) { /* storage blocked */ }
  if (seq !== crateRenderSeq) return;
  const counts = { all: items.length };
  items.forEach((it) => { counts[it.tag || 'none'] = (counts[it.tag || 'none'] || 0) + 1; });
  $('.crate-tags').innerHTML = ['all', ...TAGS].map((t) => `<button class="k xs ctag${t === filter ? ' sel' : ''}" data-tag="${t}">${t.toUpperCase()} ${counts[t] || 0}</button>`).join('');
  $$('.ctag').forEach((b) => b.addEventListener('click', () => { filter = b.dataset.tag; renderCrate(); }));
  const shown = items.filter((it) => filter === 'all' || it.tag === filter);
  list.innerHTML = shown.length ? '' : `<div class="it"><small>${items.length ? 'NOTHING WITH THIS TAG YET.' : 'EMPTY. PRESS + CRATE ON THE SAMPLE OR PAD PAGE TO KEEP A SOUND HERE.'}</small></div>`;
  shown.forEach((it) => {
    const row = document.createElement('div');
    row.className = 'it crate-it';
    row.dataset.id = it.id;
    row.innerHTML = `<button class="k xs cplay" aria-label="Play ${escapeHtml(it.name)}">▶</button><span>${escapeHtml(it.name)}</span><small>${fmt(it.dur)}</small>
      <select class="lcdsel ctag-sel" aria-label="Tag">${['', ...TAGS].map((t) => `<option value="${t}"${t === it.tag ? ' selected' : ''}>${t ? t.toUpperCase() : 'TAG…'}</option>`).join('')}</select>
      <button class="k xs cload" title="Make it the sample (undoable)">LOAD</button>
      <select class="lcdsel crow" aria-label="Put on a drum row"><option value="">→ DRUM ROW</option>${ROWS.map((r, i) => `<option value="${i}">${escapeHtml((S.labels[i] || r).toUpperCase())}</option>`).join('')}</select>
      <button class="k xs cdel">DEL</button>`;
    row.querySelector('.cplay').addEventListener('click', () => preview(it).catch((e) => toast(e.message)));
    row.querySelector('.cload').addEventListener('click', async () => { try { loadSample(await audioOf(it), it.name, { quiet: true }); toast(`Loaded “${it.name}” from the crate.`); } catch (e) { toast(e.message || 'Could not load from crate.'); } });
    row.querySelector('.ctag-sel').addEventListener('change', async (e) => { try { it.tag = (e.target as HTMLSelectElement).value; await DISK.crateUpdate(it); renderCrate(); } catch (err) { toast(err.message || 'Could not update tag.'); } });
    row.querySelector('.crow').addEventListener('change', async (e) => { try { const v = (e.target as HTMLSelectElement).value; if (v !== '') await toRow(it, +v); renderCrate(); } catch (err) { toast(err.message || 'Could not load onto drum row.'); } });
    const del = row.querySelector('.cdel') as HTMLButtonElement;
    del.addEventListener('click', async () => {
      if (!del.dataset.sure) { del.dataset.sure = '1'; del.textContent = 'SURE?'; setTimeout(() => { delete del.dataset.sure; del.textContent = 'DEL'; }, 2500); return; }
      try { await DISK.crateRemove(it.id); renderCrate(); } catch (e) { toast(e.message || 'Could not remove from crate.'); }
    });
    const c = dragChip('⇢', 'crate' + it.id, async () => {
      const r = await FORMATS.encodeAudio(await audioOf(it), S.sr, S.exportFormat);
      return { data: r.data, name: `${slug(it.name)}.${r.ext}`, type: r.mime };
    }, `Drag “${it.name}” into your DAW`);
    row.insertBefore(c, del);
    list.appendChild(row);
  });
}
export function initCrate() {
  $('.crate-add').addEventListener('click', addSelection);
  $('.crate-pad').addEventListener('click', addPad);
  renderCrate();
}
