import { S } from '../state';
import { resumeAudio, updateNoise } from '../engine';
import { $ } from './panel';
import { drawWave } from './wave';
import { updateTransport } from './updaters';

// ---------------- preview of the processed sample
export async function playSelection(restart = false) {
  await resumeAudio();
  if (!restart && S.preview) return stopPreview();
  stopPreview();
  if (!S.procBuf) return;
  const n = S.ctx.createBufferSource();
  n.buffer = S.procBuf;
  n.loop = S.loopPreview;
  n.connect(S.mix.sampleBus);
  const t0 = S.ctx.currentTime + 0.01;
  n.start(t0);
  S.preview = { node: n, loop: S.loopPreview };
  S.playhead = { t0, from: 0, to: 1, loop: S.loopPreview, rate: 1, buf: S.procBuf };
  n.onended = () => { if (S.preview && S.preview.node === n) { S.preview = null; S.playhead = null; updateTransport(); drawWave(); updateNoise(); } };
  updateTransport(); updateNoise();
  animate();
}
export function stopPreview() {
  const had = !!S.preview;
  if (!had) return;
  try { S.preview.node.stop(); } catch (e) { /* noop */ }
  S.preview = null;
  S.playhead = null;
  drawWave();
  if ($('.play')) updateTransport();
  updateNoise();
}
let rafOn = false;
export function animate() {
  if (rafOn) return;
  rafOn = true;
  const loop = () => {
    if (S.view !== 'open') { rafOn = false; return; } // hidden: no redraws
    const ph = S.playhead;
    const alive = !!(ph && (ph.loop || S.ctx.currentTime < ph.t0 + ((ph.to - ph.from) * ph.buf.duration) / (ph.rate || 1) + 0.05));
    if (ph && !alive) { S.playhead = null; drawWave(); }
    else if (alive) drawWave();
    if (alive || S.playing || S.held.size) requestAnimationFrame(loop);
    else rafOn = false;
  };
  requestAnimationFrame(loop);
}
