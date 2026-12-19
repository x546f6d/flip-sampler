import type { Target } from './types';
import { FX, MAX_REC_SECONDS, PERF, RING_SECONDS, WORKLET_URL } from './config';
import { S } from './state';
import { stopCapture } from './capture';
import { loadKit } from './kit';
import { updateListenDot } from './ui/updaters';

// ================================================================ audio engine
export function buildMix(ctx: BaseAudioContext, offline = false, noise = true, noiseStopAt?: number) {
  const G = (v = 1) => { const g = ctx.createGain(); g.gain.value = v; return g; };
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -6; comp.knee.value = 6; comp.ratio.value = 10;
  comp.attack.value = 0.003; comp.release.value = 0.15;
  const master = G(0.72); // the compressor adds its own make-up gain
  const clip = ctx.createWaveShaper(); // gentle soft-clip so loud mixes never hard-clip
  const cv = new Float32Array(2048);
  for (let i = 0; i < cv.length; i++) { const x = (i / (cv.length - 1)) * 2 - 1; cv[i] = Math.tanh(1.3 * x) / Math.tanh(1.3); }
  clip.curve = cv;
  let perf = null;
  if (!offline) { perf = PERF.build(ctx); master.connect(perf.input); perf.output.connect(comp); } else master.connect(comp);
  comp.connect(clip); clip.connect(ctx.destination);
  const fx = FX.build(ctx);
  fx.set(S.fx, S.bpm);
  fx.noise(!!offline && noise, noiseStopAt);
  fx.output.connect(master);
  const bus = (vol, trimV = 1) => {
    const g = G(vol), trim = G(trimV), duck = G(1), direct = G(1), send = G(0);
    g.connect(trim); trim.connect(duck);
    duck.connect(direct); direct.connect(master);
    duck.connect(send); send.connect(fx.input);
    return { g, duck, direct, send };
  };
  const buses = { drums: bus(S.drumVol), sample: bus(S.sampleVol), keys: bus(S.keysVol, 0.5) };
  const route = () => {
    Object.entries(buses).forEach(([name, b]) => {
      const on = !!S.fx.route[name];
      b.direct.gain.value = on ? 0 : 1;
      b.send.gain.value = on ? 1 : 0;
    });
  };
  route();
  return {
    master, output: clip, fx, buses, route, perf, drumBus: buses.drums.g, sampleBus: buses.sample.g, keysBus: buses.keys.g,
    duck: { sample: buses.sample.duck.gain, keys: buses.keys.duck.gain },
  };
}
export const target = (ctx, mix): Target => ({ ctx, drumBus: mix.drumBus, sampleBus: mix.sampleBus, keysBus: mix.keysBus, duck: mix.duck, v: { choke: {} } });

export function initAudio() {
  if (S.ctx) return;
  S.ctx = new AudioContext({ latencyHint: 'interactive' });
  S.sr = S.ctx.sampleRate;
  S.mix = buildMix(S.ctx);
  S.live = target(S.ctx, S.mix);
  S.perf = S.mix.perf;
  S.perf.setFilter(S.perfFilter);
  // Capture tap: video audio -> recorder (AudioWorklet, or ScriptProcessor fallback) -> silent gain -> destination
  S.capMute = S.ctx.createGain();
  S.capMute.gain.value = 0;
  S.capMute.connect(S.ctx.destination);
  setupRecorder();
  setInterval(ensureCapture, 1000);
  if (S.audioLoaded) loadKit(S.kitId, { keepPattern: true, quiet: true });
}
async function setupRecorder() {
  try {
    if (!WORKLET_URL || !S.ctx.audioWorklet) throw new Error('AudioWorklet unavailable');
    await S.ctx.audioWorklet.addModule(WORKLET_URL);
    const node = new AudioWorkletNode(S.ctx, 'flip-capture', {
      numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1], channelCount: 2, channelCountMode: 'explicit', channelInterpretation: 'speakers',
    });
    node.port.onmessage = (e) => ingest(e.data[0], e.data[1], false);
    S.recorder = node; S.recorderType = 'worklet';
  } catch (e) {
    console.debug('[FLIP] using ScriptProcessor capture:', e.message);
    const sp = S.ctx.createScriptProcessor(4096, 2, 2);
    sp.channelCountMode = 'explicit';
    sp.channelCount = 2;
    sp.onaudioprocess = (ev) => {
      const ib = ev.inputBuffer;
      ingest(ib.getChannelData(0), ib.numberOfChannels > 1 ? ib.getChannelData(1) : ib.getChannelData(0), true);
    };
    S.recorder = sp; S.recorderType = 'script';
  }
  S.recorder.connect(S.capMute);
  if (S.capNode) { try { S.capNode.connect(S.recorder); } catch (e) { /* noop */ } }
  ensureCapture();
}
export async function resumeAudio() {
  initAudio();
  // without a click on the page first, Chrome keeps resume() waiting: don't hang the caller on it
  if (S.ctx.state !== 'running') { try { await Promise.race([S.ctx.resume(), new Promise((r) => setTimeout(r, 300))]); } catch (e) { /* needs a gesture */ } }
}
export const updateFx = () => { if (S.mix) { S.mix.fx.set(S.fx, S.bpm); S.mix.route(); } };
export const updateNoise = () => { if (S.mix) S.mix.fx.noise(S.playing || !!S.preview || !!S.stems.preview || S.held.size > 0); };

export function findVideo() {
  const vids = [...document.querySelectorAll('video')];
  return vids.find((v) => !v.paused && !v.ended && v.readyState > 2)
    || document.querySelector('video.html5-main-video')
    || vids.find((v) => v.readyState > 0) || vids[0] || null;
}
let lastSrc = '';
const watchedVideos = new WeakSet<HTMLVideoElement>();
export function resetCapture() {
  if (S.capNode) { try { S.capNode.disconnect(); } catch (e) { /* noop */ } S.capNode = null; }
  if (S.capStream) { S.capStream.getTracks().forEach((t) => t.stop()); S.capStream = null; }
  S.capTrack = null; S.listening = false;
  S.ringFilled = 0; S.ringPos = 0;
  ensureCapture();
}
export function ensureCapture() {
  if (!S.ctx) return;
  if (S.ctx.state !== 'running') S.ctx.resume().catch(() => {});
  const v = findVideo();
  if (!v) {
    if (S.capNode) { try { S.capNode.disconnect(); } catch (e) { /* noop */ } S.capNode = null; }
    S.capTrack = null; S.video = null; S.listening = false;
    updateListenDot();
    return;
  }
  if (!watchedVideos.has(v)) {
    watchedVideos.add(v);
    v.addEventListener('emptied', () => { if (S.video === v) resetCapture(); });
  }
  const src = v.currentSrc || '';
  if (src !== lastSrc) { lastSrc = src; S.ringFilled = 0; S.ringPos = 0; }
  if (S.capStream) S.capStream.getVideoTracks().forEach((t) => t.readyState === 'live' && t.stop()); // audio only
  const liveAudio = S.capStream && S.capStream.getAudioTracks().find((t) => t.readyState === 'live');
  if (v === S.video && S.capTrack && liveAudio === S.capTrack) { updateListenDot(); return; }
  try {
    // Re-use the element's stream (YouTube swaps tracks in it when the next video loads);
    // only ask for a fresh one when the element changed or the stream has stayed dead.
    S.deadChecks = liveAudio ? 0 : (S.deadChecks || 0) + 1;
    let stream = v === S.video ? S.capStream : null;
    if (!stream || S.deadChecks > 3) {
      const next = (v as HTMLVideoElement & { captureStream(): MediaStream }).captureStream();
      if (S.capStream && S.capStream !== next) S.capStream.getTracks().forEach((t) => t.stop());
      stream = next;
      S.deadChecks = 0;
    }
    S.video = v;
    S.capStream = stream;
    stream.getVideoTracks().forEach((t) => t.stop());
    const track = stream.getAudioTracks().find((t) => t.readyState === 'live');
    if (!track) {
      if (S.capNode) { try { S.capNode.disconnect(); } catch (e) { /* noop */ } S.capNode = null; }
      S.capTrack = null; S.listening = false;
      updateListenDot();
      return;
    }
    if (S.capNode) { try { S.capNode.disconnect(); } catch (e) { /* noop */ } }
    const node = S.ctx.createMediaStreamSource(new MediaStream([track]));
    if (S.recorder) node.connect(S.recorder);
    S.capTrack = track;
    S.capNode = node;
  } catch (e) {
    console.debug('[FLIP] capture not ready', e);
  }
  updateListenDot();
}
// copy = true when the arrays are reused by the browser (ScriptProcessor); worklet blocks are ours to keep
function ingest(L, R, copy) {
  const v = S.video;
  const playing = !!v && !v.paused && !v.ended && v.readyState > 2;
  S.listening = playing && !!S.capTrack;
  if (!playing) {
    if (!copy && S.recorder && S.recorderType === 'worklet') {
      try { (S.recorder as AudioWorkletNode).port.postMessage([L, R], [L.buffer, R.buffer]); } catch (e) { /* noop */ }
    }
    return;
  }
  const n = L.length;
  if (!S.ring) {
    const len = Math.ceil(RING_SECONDS * S.sr);
    S.ring = [new Float32Array(len), new Float32Array(len)];
  }
  const len = S.ring[0].length;
  const p = S.ringPos;
  const first = Math.min(n, len - p);
  S.ring[0].set(L.subarray(0, first), p);
  S.ring[1].set(R.subarray(0, first), p);
  if (first < n) {
    S.ring[0].set(L.subarray(first), 0);
    S.ring[1].set(R.subarray(first), 0);
  }
  S.ringPos = (p + n) % len;
  S.ringFilled = Math.min(len, S.ringFilled + n);
  if (S.recording) {
    S.recChunks.push(copy ? [L.slice(), R.slice()] : [L, R]);
    S.recLen += n;
    if (S.recLen > MAX_REC_SECONDS * S.sr) setTimeout(stopCapture, 0);
  } else if (!copy && S.recorder && S.recorderType === 'worklet') {
    try { (S.recorder as AudioWorkletNode).port.postMessage([L, R], [L.buffer, R.buffer]); } catch (e) { /* noop */ }
  }
}
export const videoTitle = () => {
  const els = [...document.querySelectorAll('h1.ytd-watch-metadata yt-formatted-string, h1.title, ytmusic-player-bar .title')];
  const el = els.find((n) => !n.closest('[hidden]') && (n as HTMLElement).offsetParent !== null && n.textContent && n.textContent.trim());
  return ((el && el.textContent) || document.title || 'YouTube').replace(/^\(\d+\)\s*/, '').replace(/\s*-\s*YouTube( Music)?$/, '').trim();
};
