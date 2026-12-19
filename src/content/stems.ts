import { DSP, MAX_STEM_SECONDS, STEMS } from './config';
import { S } from './state';
import { resumeAudio, updateNoise } from './engine';
import { loadSample } from './capture';
import { stopBeat } from './sequencer';
import { renderStems } from './ui/stems';
import { lcdMsg, toast } from './ui/updaters';
import { stopPreview } from './ui/preview';

// ================================================================ stems
export async function splitStems() {
  if (S.stems.busy) return;
  if (!S.src) return toast('Sample something first.');
  stopStemPreview();
  S.stems.busy = true;
  renderStems();
  try {
    await resumeAudio();
    if (!S.src) { toast('Sample something first.'); return; }
    const len = S.src[0].length;
    const a = Math.floor(S.sel[0] * len), b = Math.floor(S.sel[1] * len);
    if ((b - a) / S.sr > MAX_STEM_SECONDS) { toast(`Select ${MAX_STEM_SECONDS} s or less to split (drag a part, then CROP).`); return; }
    const srcName = S.name;
    const res = await STEMS.split(DSP.slice(S.src, a, b), S.sr, (p) => {
      const n = Math.round(p * 16);
      lcdMsg(`SPLITTING ${'█'.repeat(n)}${'░'.repeat(16 - n)} ${Math.round(p * 100)}%`, true);
    });
    S.stems.result = res;
    S.stems.name = srcName;
    S.stems.bufs = {};
    STEMS.NAMES.forEach((n) => (S.stems.bufs[n] = DSP.makeBuffer(S.ctx, res[n], S.sr)));
    S.stems.mute = {}; S.stems.solo = {};
    toast(res.mono
      ? 'Split done. This part is mono, so vocals can’t be separated by position and stay in MUSIC. Drums and bass split fine.'
      : 'Split into drums, bass, vocals and music. Mute or solo, then USE AS SAMPLE.');
  } catch (e) {
    console.error('[FLIP]', e);
    toast('Split failed: ' + e.message);
  } finally {
    S.stems.busy = false;
    renderStems();
  }
}
export function stemGain(name) {
  const st = S.stems;
  const anySolo = STEMS.NAMES.some((n) => st.solo[n]);
  const on = anySolo ? !!st.solo[name] : !st.mute[name];
  return on ? st.vol[name] : 0;
}
export function updateStemGains() {
  const p = S.stems.preview;
  if (!p) return;
  STEMS.NAMES.forEach((n) => p.gains[n].gain.setTargetAtTime(stemGain(n), S.ctx.currentTime, 0.01));
}
let previewStarting = false;
export async function toggleStemPreview() {
  if (S.stems.preview) return stopStemPreview();
  if (previewStarting) return;
  if (!S.stems.bufs) return toast('Press SPLIT first.');
  previewStarting = true;
  try {
    await resumeAudio();
    if (S.stems.preview || !S.stems.bufs) return;
    stopPreview();
    if (S.playing) stopBeat();
    const t = S.ctx.currentTime + 0.03;
    const p = { nodes: [], gains: {} };
    STEMS.NAMES.forEach((n) => {
      const g = S.ctx.createGain();
      g.gain.value = stemGain(n);
      g.connect(S.mix.sampleBus);
      const src = S.ctx.createBufferSource();
      src.buffer = S.stems.bufs[n];
      src.loop = true;
      src.connect(g);
      src.start(t);
      p.nodes.push(src); p.gains[n] = g;
    });
    S.stems.preview = p;
    renderStems(); updateNoise();
  } finally {
    previewStarting = false;
  }
}
export function stopStemPreview() {
  const p = S.stems.preview;
  if (!p) return;
  p.nodes.forEach((n) => { try { n.stop(); } catch (e) { /* noop */ } });
  S.stems.preview = null;
  renderStems(); updateNoise();
}
export function useStems() {
  const st = S.stems;
  if (!st.result) return toast('Press SPLIT first.');
  const used = STEMS.NAMES.filter((n) => stemGain(n) > 0);
  if (!used.length) return toast('Everything is muted.');
  const len = st.result.drums[0].length;
  const mix = [new Float32Array(len), new Float32Array(len)];
  used.forEach((n) => {
    const g = stemGain(n);
    for (let c = 0; c < 2; c++) { const d = st.result[n][c]; for (let i = 0; i < len; i++) mix[c][i] += d[i] * g; }
  });
  stopStemPreview();
  loadSample(mix, `${st.name} [${used.join('+')}]`, { quiet: true });
  toast(`Now sampling ${used.map((u) => u.toUpperCase()).join(' + ')}. UNDO brings back the full sample.`);
}
