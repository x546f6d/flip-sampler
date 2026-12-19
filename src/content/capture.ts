import { checkpoint } from './history';
import { DSP, RECENT_BYTES, audioBytes, clamp, fmt, fmtClock } from './config';
import { S } from './state';
import { ensureCapture, findVideo, resumeAudio, videoTitle } from './engine';
import { process } from './process';
import { setBpm } from './kit';
import { stopStemPreview } from './stems';
import { stopCratePreview } from './crate';
import { changed } from './projects';
import { $ } from './ui/panel';
import { renderPads, renderRecent } from './ui/pads';
import { drawWave } from './ui/wave';
import { syncBeatControls, toast, updateCaptureUI } from './ui/updaters';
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
  const trimmed = readRingTrimmed();
  if (!trimmed) return toast('The last seconds were silent.');
  const v = S.video;
  loadSample(trimmed, `${videoTitle()} @ ${fmtClock(Math.max(0, (v ? v.currentTime : 0) - S.ringFilled / S.sr))}`);
}
function readRingTrimmed(): Float32Array[] | null {
  if (!S.ring || S.ringFilled < S.sr * 0.2) return null;
  const len = S.ring[0].length;
  const n = S.ringFilled;
  const start = (S.ringPos - n + len) % len;
  const ch = [new Float32Array(n), new Float32Array(n)];
  const first = Math.min(n, len - start);
  for (let c = 0; c < 2; c++) {
    ch[c].set(S.ring[c].subarray(start, start + first), 0);
    if (first < n) ch[c].set(S.ring[c].subarray(0, n - first), first);
  }
  return DSP.trimSilence(ch, S.sr);
}
function estimateBpm(onsets: { t: number; s: number }[], fallback: number): number | null {
  if (onsets.length < 4) return null;
  // Histogram of inter-onset intervals folded into 70..150 BPM (0.5 BPM bins)
  const bins = new Float64Array(161); // 70.0 .. 150.0
  for (let i = 0; i < onsets.length; i++) {
    for (let j = i + 1; j < onsets.length && j <= i + 8; j++) {
      const dt = onsets[j].t - onsets[i].t;
      if (dt < 0.16 || dt > 2.5) continue;
      let bpm = 60 / dt;
      while (bpm < 70) bpm *= 2;
      while (bpm > 150) bpm /= 2;
      const w = onsets[i].s * onsets[j].s;
      const idx = Math.round((bpm - 70) * 2);
      for (let d = -2; d <= 2; d++) {
        const k = idx + d;
        if (k >= 0 && k < bins.length) bins[k] += w * Math.exp(-0.5 * d * d);
      }
    }
  }
  let best = -1, bestScore = 0;
  for (let k = 0; k < bins.length; k++) {
    const cand = 70 + k * 0.5;
    // gentle preference near current BPM / classic 80-130 pocket
    const prior = 1 + 0.12 * Math.exp(-Math.pow((cand - clamp(fallback, 75, 135)) / 35, 2));
    const sc = bins[k] * prior;
    if (sc > bestScore) { bestScore = sc; best = k; }
  }
  if (best < 0 || bestScore <= 0) return null;
  return Math.round((70 + best * 0.5) * 10) / 10;
}
export async function autoGrab(bars: 2 | 4) {
  await resumeAudio();
  if (!S.ring || S.ringFilled < S.sr * 0.5) return toast('Play a video for a few seconds first, then press AUTO 2B or 4B.');
  const trimmed = readRingTrimmed();
  if (!trimmed) return toast('The last seconds were silent.');
  const dur = trimmed[0].length / S.sr;
  const onsets = DSP.onsets(trimmed, S.sr, 16);
  const est = estimateBpm(onsets, S.bpm);
  const bpm = est || S.bpm;
  const loopSec = bars * 4 * (60 / bpm);
  let s0 = 0, s1 = 1;
  if (dur > loopSec * 1.01) {
    // Pick the strongest onset that leaves room for a full N-bar loop (preferring recent bars)
    const maxStart = dur - loopSec;
    const cands = onsets.filter((o) => o.t >= 0 && o.t <= maxStart);
    let startSec = Math.max(0, dur - loopSec);
    if (cands.length) {
      let best = cands[0], bestSc = -1;
      for (const o of cands) {
        const recency = 0.75 + 0.25 * (o.t / Math.max(0.01, maxStart));
        if (o.s * recency > bestSc) { bestSc = o.s * recency; best = o; }
      }
      startSec = best.t;
    }
    s0 = clamp(startSec / dur, 0, 1);
    s1 = clamp((startSec + loopSec) / dur, s0 + 0.01, 1);
  }
  const v = S.video;
  const label = `${videoTitle()} (${bars}B)`;
  setBpm(bpm, true);
  S.loopBars = bars;
  syncBeatControls();
  loadSample(trimmed, label, { quiet: true, keepSel: { sel: [s0, s1], markers: [] } });
  const got = (s1 - s0) * dur;
  toast(est
    ? `AUTO ${bars}-BAR LOOP @ ${bpm.toFixed(1)} BPM (${fmt(got)}). USE TAP ANYTIME TO FINE-TUNE.`
    : `AUTO ${bars}-BAR LOOP @ ${bpm.toFixed(1)} BPM (CURRENT TEMPO · USE TAP IF NEEDED).${v ? '' : ''}`);
}
export function normalizeSample() {
  if (!S.src) return toast('Sample something first.');
  const len = S.src[0].length;
  const a = Math.max(0, Math.floor(S.sel[0] * len));
  const b = Math.min(len, Math.ceil(S.sel[1] * len));
  let peak = 0;
  for (const ch of S.src) {
    for (let i = a; i < b; i++) { const v = Math.abs(ch[i]); if (v > peak) peak = v; }
  }
  if (peak < 1e-5) return toast('Selection is silent.');
  const target = 0.944; // -0.5 dB headroom
  const gain = target / peak;
  if (Math.abs(gain - 1) < 0.02) return toast('Sample is already normalized.');
  snapshot();
  S.src = S.src.map((ch) => {
    const out = new Float32Array(ch.length);
    for (let i = 0; i < ch.length; i++) out[i] = clamp(ch[i] * gain, -1, 1);
    return out;
  });
  S.srcVer++; S.peaks = null; S.peakMaxFor = null; S.ovFor = null;
  drawWave(); process(); changed();
  const db = 20 * Math.log10(gain);
  toast(`Normalized sample (${db >= 0 ? '+' : ''}${db.toFixed(1)} dB). UNDO reverts.`);
}

// ---- YouTube timestamp bookmarks (saved per video ID in browser storage)
const videoKey = () => {
  try {
    const v = new URLSearchParams(location.search).get('v');
    return v ? `yt:${v}` : `p:${location.hostname}${location.pathname}`;
  } catch (e) { return 'local'; }
};
const marksStore = {
  getAll: (): Promise<Record<string, { t: number; label: string }[]>> => new Promise((res) => {
    try { chrome.storage.local.get('crateMarks', (v) => res(((v && v.crateMarks) || {}) as Record<string, { t: number; label: string }[]>)); } catch (e) { res({}); }
  }),
  setAll: (o: Record<string, { t: number; label: string }[]>) => {
    try { chrome.storage.local.set({ crateMarks: o }); } catch (e) { /* noop */ }
  },
};
async function persistMarks() {
  const all = await marksStore.getAll();
  const key = videoKey();
  if (S.marks.length) all[key] = S.marks.slice(0, 12);
  else delete all[key];
  const keys = Object.keys(all);
  while (keys.length > 40) delete all[keys.shift()!];
  marksStore.setAll(all);
}
export async function loadMarks() {
  const all = await marksStore.getAll();
  S.marks = (all[videoKey()] || []).slice(0, 12);
  renderMarks();
}
export function addMark() {
  const v = S.video || findVideo();
  if (!v) return toast('No video found on this page.');
  const t = Math.max(0, +(v.currentTime || 0).toFixed(1));
  if (S.marks.some((m) => Math.abs(m.t - t) < 0.5)) return toast(`Bookmark at ${fmtClock(t)} already exists.`);
  if (S.marks.length >= 12) return toast('12 bookmarks max per video. Right-click a mark to remove it.');
  S.marks.push({ t, label: fmtClock(t) });
  S.marks.sort((a, b) => a.t - b.t);
  persistMarks();
  renderMarks();
  toast(`Bookmarked ${fmtClock(t)}. Click to jump back anytime.`);
}
export function renderMarks() {
  const el = $('.mark-list');
  if (!el) return;
  el.innerHTML = '';
  if (!S.marks.length) { el.innerHTML = '<small class="note">SAVE VIDEO TIMESTAMPS TO JUMP BACK</small>'; return; }
  S.marks.forEach((m) => {
    const b = document.createElement('button');
    b.className = 'k xs mark-chip';
    b.textContent = m.label;
    b.title = `Jump video to ${m.label} · right-click to remove`;
    b.dataset.t = String(m.t);
    b.addEventListener('click', () => {
      const v = S.video || findVideo();
      if (!v) return toast('No video found.');
      v.currentTime = m.t;
      if (v.paused) v.play().catch(() => {});
      toast(`Jumped to ${m.label}.`);
    });
    b.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      S.marks = S.marks.filter((x) => x !== m);
      persistMarks();
      renderMarks();
    });
    el.appendChild(b);
  });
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
