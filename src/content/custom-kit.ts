import { DR, ROWS } from './config';
import { S } from './state';
import { resumeAudio } from './engine';
import { snapshot } from './capture';
import { playBuf } from './voices';
import { changed } from './projects';
import { renderPads } from './ui/pads';
import { renderGridLabels, renderKitChips } from './ui/grid';
import { toast } from './ui/updaters';

// ================================================================ custom drum sounds
async function decodeFile(file) {
  await resumeAudio();
  return S.ctx.decodeAudioData(await file.arrayBuffer());
}
export async function loadKitFiles(files) {
  const list = [...files].filter((f) => /^audio\//.test(f.type) || /\.(wav|mp3|aif|aiff|flac|ogg|m4a)$/i.test(f.name));
  if (!list.length) return toast('No audio files found.');
  await resumeAudio();
  if (!S.kitBuffers.length) S.kitBuffers = await DR.loadKit(S.ctx, S.kitId === 'custom' ? 'boombap' : S.kitId);
  const nextBufs = S.kitBuffers.slice();
  const nextLabels = S.labels.slice();
  const used = new Set();
  let count = 0;
  for (const f of list) {
    let row = DR.rowForName(f.name);
    if (!row || used.has(row)) row = ROWS.find((r) => !used.has(r));
    if (!row) break;
    try {
      const buf = await decodeFile(f);
      used.add(row);
      const i = ROWS.indexOf(row);
      nextBufs[i] = buf;
      nextLabels[i] = f.name.replace(/\.[^.]+$/, '').slice(0, 9);
      count++;
    } catch (e) { toast(`Couldn’t read ${f.name}`); }
  }
  if (count) {
    snapshot();
    S.kitBuffers = nextBufs;
    S.labels = nextLabels;
    S.kitId = 'custom'; S.kitVer++;
    renderKitChips(); renderGridLabels(); renderPads(); changed();
    toast(`Loaded ${count} sound${count > 1 ? 's' : ''} into your custom kit.`);
  }
}
export async function replaceRow(i, file) {
  try {
    const buf = await decodeFile(file);
    if (!S.kitBuffers.length) S.kitBuffers = await DR.loadKit(S.ctx, S.kitId === 'custom' ? 'boombap' : S.kitId);
    snapshot();
    S.kitBuffers = S.kitBuffers.slice();
    S.kitBuffers[i] = buf;
    S.labels = S.labels.slice();
    S.labels[i] = file.name.replace(/\.[^.]+$/, '').slice(0, 9);
    S.kitId = 'custom'; S.kitVer++;
    renderKitChips(); renderGridLabels(); renderPads(); changed();
    playBuf(S.ctx, buf, S.mix.drumBus, S.ctx.currentTime + 0.01);
  } catch (e) { toast(`Couldn’t read ${file.name}`); }
}
