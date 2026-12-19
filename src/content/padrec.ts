import { DSP, MAX_REC_SECONDS, fmt, fmtClock } from './config';
import { S } from './state';
import { resumeAudio, updateNoise } from './engine';
import { loadSample } from './capture';
import { cancelClicks, click, playBuf } from './voices';
import { stepDur } from './sequencer';
import { $ } from './ui/panel';
import { renderPadRecDragChip, syncAllDragReady } from './ui/drag';
import { toast } from './ui/updaters';

// ================================================================ live pad audio recorder (resamples pads only, zero click bleed)
function ingestPadRec(L: Float32Array, R: Float32Array) {
  if (!S.padRec.recording) return;
  S.padRec.chunks.push([L.slice(), R.slice()]);
  S.padRec.len += L.length;
  if (S.padRec.len >= MAX_REC_SECONDS * S.sr) stopPadRec();
}

export function stopPadRecClick() {
  if (S.padRec.clkTimer) {
    clearInterval(S.padRec.clkTimer);
    S.padRec.clkTimer = 0;
  }
  if (!S.playing) cancelClicks();
}

export function syncPadRecClick() {
  // Run standalone metronome only while recording live pad audio and the beat sequencer isn't playing
  if (!S.padRec.recording || !S.click || S.playing || !S.ctx) {
    stopPadRecClick();
    return;
  }
  if (S.padRec.clkTimer) return;
  const ctx = S.ctx;
  S.padRec.clkStep = 0;
  S.padRec.clkNext = ctx.currentTime + 0.04;
  const tick = () => {
    if (!S.padRec.recording || !S.click || S.playing || !S.ctx) { stopPadRecClick(); return; }
    const now = S.ctx.currentTime;
    const rate = S.clickRate || 4;
    const interval = stepDur() * rate;
    if (now - S.padRec.clkNext > 0.25) S.padRec.clkNext = now + 0.04;
    while (S.padRec.clkNext < now + 0.12) {
      click(S.padRec.clkNext, S.padRec.clkStep % 16 === 0);
      S.padRec.clkNext += interval;
      S.padRec.clkStep += rate;
    }
  };
  tick();
  S.padRec.clkTimer = window.setInterval(tick, 25);
}

export function stopPadRecPreview() {
  if (S.padRec.preview) {
    try { S.padRec.preview.stop(); } catch (e) { /* noop */ }
    S.padRec.preview = null;
  }
  updatePadRecUI();
}

export function updatePadRecUI() {
  const rec = $('.pad-rec');
  const play = $('.pad-rec-play');
  const load = $('.pad-rec-load');
  const clr = $('.pad-rec-clr');
  if (!rec) return;
  const has = !!S.padRec.buf;
  rec.classList.toggle('on', S.padRec.recording);
  rec.classList.toggle('blink', S.padRec.recording);
  rec.innerHTML = S.padRec.recording
    ? `<i class="led"></i>STOP ${fmtClock(S.padRec.len / S.sr)}`
    : '<i class="led"></i>REC PADS';
  if (play) {
    play.disabled = !has || S.padRec.recording;
    play.textContent = S.padRec.preview ? '■ STOP' : has ? `▶ ${fmt(S.padRec.buf.duration)}` : '▶ PLAY';
  }
  if (load) load.disabled = !has || S.padRec.recording;
  if (clr) clr.disabled = !has || S.padRec.recording;
  renderPadRecDragChip();
}

export async function startPadRec() {
  if (S.padRec.recording) return;
  await resumeAudio();
  stopPadRecPreview();
  if (!S.mix || !S.mix.output) return toast('Audio engine not ready yet.');
  S.padRec.chunks = [];
  S.padRec.len = 0;
  S.padRec.recording = true;
  try {
    let tap: AudioNode;
    if (S.recorderType === 'worklet') {
      const wn = new AudioWorkletNode(S.ctx, 'flip-capture', {
        numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1],
        channelCount: 2, channelCountMode: 'explicit', channelInterpretation: 'speakers',
      });
      wn.port.onmessage = (e) => ingestPadRec(e.data[0], e.data[1]);
      tap = wn;
    } else {
      const sp = S.ctx.createScriptProcessor(2048, 2, 2);
      sp.channelCountMode = 'explicit';
      sp.channelCount = 2;
      sp.onaudioprocess = (ev) => {
        const ib = ev.inputBuffer;
        ingestPadRec(ib.getChannelData(0), ib.numberOfChannels > 1 ? ib.getChannelData(1) : ib.getChannelData(0));
      };
      tap = sp;
    }
    S.mix.output.connect(tap);
    tap.connect(S.capMute);
    S.padRec.node = tap;
  } catch (e) {
    S.padRec.recording = false;
    updatePadRecUI();
    return toast('Could not start pad recorder.');
  }
  syncPadRecClick();
  updatePadRecUI();
  updateNoise();
  toast(S.click ? 'REC PADS ON (METRONOME WILL NOT BLEED). PLAY THE PADS, THEN PRESS STOP.' : 'REC PADS ON. PLAY THE PADS, THEN PRESS STOP.');
}

export function stopPadRec() {
  if (!S.padRec.recording) return;
  S.padRec.recording = false;
  stopPadRecClick();
  if (S.padRec.node) {
    try { S.mix && S.mix.output && S.mix.output.disconnect(S.padRec.node); } catch (e) { /* noop */ }
    try { S.padRec.node.disconnect(); } catch (e) { /* noop */ }
    S.padRec.node = null;
  }
  const n = S.padRec.len;
  const rawL = new Float32Array(n), rawR = new Float32Array(n);
  let p = 0;
  for (const [l, r] of S.padRec.chunks) { rawL.set(l, p); rawR.set(r, p); p += l.length; }
  S.padRec.chunks = [];
  S.padRec.len = 0;
  const trimmed = n > 0 ? DSP.trimSilence([rawL, rawR], S.sr, 0.001) : null;
  if (!trimmed || trimmed[0].length < Math.round(S.sr * 0.04)) {
    updatePadRecUI();
    updateNoise();
    return toast('No pad audio recorded. Hit the pads while REC PADS is on.');
  }
  DSP.fadeEdges(trimmed, S.sr, 0.004);
  S.padRec.ch = trimmed;
  S.padRec.buf = DSP.makeBuffer(S.ctx, trimmed, S.sr);
  S.padRec.ver++;
  updatePadRecUI();
  syncAllDragReady();
  updateNoise();
  toast(`Recorded ${fmt(S.padRec.buf.duration)} of pads! Click PLAY, → SAMPLE, or drag PAD REC.`);
}

export function togglePadRec() {
  if (S.padRec.recording) stopPadRec();
  else startPadRec();
}

export async function togglePadRecPreview() {
  if (S.padRec.preview) { stopPadRecPreview(); return; }
  if (!S.padRec.buf) return;
  await resumeAudio();
  const n = playBuf(S.ctx, S.padRec.buf, S.ctx.destination, S.ctx.currentTime + 0.005);
  S.padRec.preview = n;
  n.onended = () => { if (S.padRec.preview === n) { S.padRec.preview = null; updatePadRecUI(); } };
  updatePadRecUI();
}

export function loadPadRecAsSample() {
  if (!S.padRec.ch) return;
  stopPadRecPreview();
  loadSample(S.padRec.ch.map((c) => c.slice()), `${S.name || 'FLIP'} pads`);
  toast('Pad recording loaded into the LCD sample.');
}

export function clearPadRec() {
  stopPadRecPreview();
  S.padRec.buf = null;
  S.padRec.ch = null;
  S.padRec.ver++;
  updatePadRecUI();
  syncAllDragReady();
  toast('Pad recording cleared. Press REC PADS to record a new take.');
}
