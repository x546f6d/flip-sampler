import { checkpoint } from './history';
import { DSP, RECENT_BYTES, audioBytes, fmt, fmtClock } from './config';
import { S } from './state';
import { ensureCapture, findVideo, resumeAudio, videoTitle } from './engine';
import { process } from './process';
import { stopStemPreview } from './stems';
import { stopCratePreview } from './crate';
import { changed } from './projects';
import { $ } from './ui/panel';
import { renderPads, renderRecent } from './ui/pads';
import { drawWave } from './ui/wave';
import { toast, updateCaptureUI } from './ui/updaters';
import { stopPreview } from './ui/preview';

// ================================================================ capture from the video
export async function toggleCapture() {
  if (S.recording) return stopCapture();
  await resumeAudio();
  ensureCapture();
  const v = S.video || findVideo();
  if (!v) return toast('No video on this page. Open a YouTube video first.');
  if (v.paused) { try { await v.play(); } catch (e) { /* ignore */ } ensureCapture(); }
  S.recChunks = []; S.recLen = 0;
  S.recName = `${videoTitle()} @ ${fmtClock(v.currentTime || 0)}`;
  S.recording = true;
  updateCaptureUI();
}
export function stopCapture() {
  if (!S.recording) return;
  S.recording = false;
  if (S.video && !S.video.paused) S.video.pause();
  const n = S.recLen;
  updateCaptureUI();
  if (n < S.sr * 0.05) return toast('Nothing captured. Is the video playing?');
  const ch = [new Float32Array(n), new Float32Array(n)];
  let o = 0;
  for (const [l, r] of S.recChunks) { ch[0].set(l, o); ch[1].set(r, o); o += l.length; }
  S.recChunks = [];
  const trimmed = DSP.trimSilence(ch, S.sr);
  if (!trimmed) return toast('Only silence. Some videos (films, some label music) are protected.');
  loadSample(trimmed, S.recName);
}
export async function grabLast() {
  await resumeAudio();
  if (!S.ring || S.ringFilled < S.sr * 0.2) return toast('Play a video for a few seconds first. The last 15 s is always kept ready.');
  const len = S.ring[0].length;
  const n = S.ringFilled;
  const start = (S.ringPos - n + len) % len;
  const ch = [new Float32Array(n), new Float32Array(n)];
  const first = Math.min(n, len - start);
  for (let c = 0; c < 2; c++) {
    ch[c].set(S.ring[c].subarray(start, start + first), 0);
    if (first < n) ch[c].set(S.ring[c].subarray(0, n - first), first);
  }
  const trimmed = DSP.trimSilence(ch, S.sr);
  if (!trimmed) return toast('The last seconds were silent.');
  const v = S.video;
  loadSample(trimmed, `${videoTitle()} @ ${fmtClock(Math.max(0, (v ? v.currentTime : 0) - n / S.sr))}`);
}

// a separate sample edit is about to happen: close the current undo step (see history.ts)
export const snapshot = () => checkpoint();
export function loadSample(ch, name, { recent = true, undoable = true, quiet = false, keepSel = null } = {}) {
  stopPreview();
  stopStemPreview();
  stopCratePreview();
  if (undoable) snapshot();
  S.src = ch; S.srcVer++; S.name = name; S.peaks = null; S.wview = [0, 1];
  S.sel = keepSel ? keepSel.sel : [0, 1];
  S.markers = keepSel ? keepSel.markers : [];
  if (recent) {
    S.recent.unshift({ name, src: ch });
    S.recent = S.recent.slice(0, 8);
    while (S.recent.length > 1 && audioBytes(S.recent) > RECENT_BYTES) S.recent.pop();
    renderRecent();
  }
  $('.lcd-empty').hidden = true;
  drawWave(); process(); renderPads(); changed();
  if (!quiet) toast(`Sampled ${fmt(ch[0].length / S.sr)}. Drag on the screen to pick your part.`);
}
export async function loadAudioFile(file: File) {
  if (!file) return;
  try {
    await resumeAudio();
    const buf = await S.ctx.decodeAudioData(await file.arrayBuffer());
    let ch = DSP.getChannels(buf);
    if (ch.length === 1) ch = [ch[0], ch[0].slice()];
    if (buf.sampleRate !== S.sr) ch = DSP.resample(ch, buf.sampleRate / S.sr);
    const name = file.name.replace(/\.[^.]+$/, '').slice(0, 48) || 'Dropped sample';
    loadSample(ch, name);
  } catch (e) {
    toast('Could not decode audio file. Drop a WAV, MP3, FLAC, OGG or M4A.');
  }
}
