import { refreshGroove } from './groove';
import { DSP, rateHz } from './config';
import { S } from './state';
import { analyzeKeys } from './keys';
import { changed } from './projects';
import { renderPads } from './ui/pads';
import { renderPadPage } from './ui/knobs';
import { setBusy, toast, updateInfo } from './ui/updaters';
import { playSelection } from './ui/preview';

// ================================================================ sample processing
export async function process() {
  clearTimeout(procTimer);
  if (!S.src || !S.ctx) { setBusy(false); return; }
  const ver = ++S.procVer;
  const sv = S.srcVer;
  const stale = () => ver !== S.procVer || sv !== S.srcVer || !S.src;
  setBusy(true);
  try {
    await new Promise((r) => setTimeout(r, 0));
    if (stale() || !S.ctx || !S.src[0]?.length) return;
    const len = S.src[0].length;
    let ch = DSP.slice(S.src, S.sel[0] * len, S.sel[1] * len);
    if (!ch[0]?.length) return;
    if (S.reverse) ch = DSP.reverse(ch);
    const r = Math.pow(2, S.pitch / 12);
    const tempo = S.speed / 100;
    if (S.link) ch = DSP.resample(ch, tempo);
    else {
      // HQ = phase vocoder (smooth on chords and voices), otherwise WSOLA (punchy, fast)
      const before = ch;
      const st = S.hq ? await DSP.pvAsync(ch, r / tempo, S.sr, stale) : await DSP.wsolaAsync(ch, r / tempo, S.sr, stale);
      if (!st) return; // a newer change replaced this job
      ch = DSP.resample(st, r);
      // FORMANT: keep the voice's character (and optionally move it) instead of letting it follow the pitch
      if (S.formant && (Math.abs(r - 1) > 1e-3 || S.formantShift)) {
        const f = await DSP.formantAsync(ch, before, S.sr, S.formantShift, stale);
        if (!f) return;
        ch = f;
      }
    }
    if (!ch[0]?.length) return;
    if (S.filter < 100) {
      const oc = new OfflineAudioContext(ch.length, ch[0].length, S.sr);
      const bs = oc.createBufferSource();
      bs.buffer = DSP.makeBuffer(oc, ch, S.sr);
      const f = 150 * Math.pow(2, (S.filter / 100) * 7);
      let node: AudioNode = bs;
      for (let i = 0; i < 2; i++) {
        const lp = oc.createBiquadFilter();
        lp.type = 'lowpass'; lp.frequency.value = f; lp.Q.value = i ? 0.9 : 0.6;
        node.connect(lp); node = lp;
      }
      node.connect(oc.destination);
      bs.start();
      ch = DSP.getChannels(await oc.startRendering());
    }
    if (S.rate < 100 || S.bits < 16) ch = DSP.crunch(ch, S.sr, rateHz(S.rate), S.bits);
    DSP.fadeEdges(ch, S.sr, 2);
    if (stale()) return;
    S.procBuf = DSP.makeBuffer(S.ctx, ch, S.sr);
    S.procRev = null;
    S.editVer++;
    renderPads(); updateInfo(); renderPadPage();
    if (S.preview && S.preview.loop) playSelection(true);
    if (S.tab === 'keys') analyzeKeys();
    refreshGroove();
  } catch (e) {
    console.error('[FLIP] process failed', e);
    toast('Processing failed: ' + (e && e.message ? e.message : String(e)));
  } finally {
    if (ver === S.procVer) setBusy(false);
  }
}
let procTimer = 0;
export const processSoon = () => {
  clearTimeout(procTimer);
  if (S.src && S.ctx) { procTimer = setTimeout(process, 140); setBusy(true); }
  changed();
};
export function revBuf() {
  if (!S.procRev && S.procBuf) S.procRev = DSP.makeBuffer(S.ctx, DSP.reverse(DSP.getChannels(S.procBuf)), S.sr);
  return S.procRev;
}
