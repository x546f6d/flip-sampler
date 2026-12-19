// FLIP Sampler — quick stem splitter (no AI model, runs locally in a few seconds).
// 1) STFT of left + right.  2) Harmonic/percussive separation with median filters (drums = percussive).
// 3) Harmonic lows -> bass.  4) Centre-panned harmonic mids -> vocals (needs a stereo source).
// 5) Everything left over -> music. The four stems always add back up to the original.
import DSP from './dsp';

const N = 4096, HOP = 1024, K = N / 2 + 1, MED = 17;
const yieldUI = () => new Promise((r) => setTimeout(r, 0));

function slideInsert(sorted: Float32Array, n: number, val: number) {
  let lo = 0, hi = n;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (sorted[mid] < val) lo = mid + 1; else hi = mid; }
  for (let i = n; i > lo; i--) sorted[i] = sorted[i - 1];
  sorted[lo] = val;
}
function slideReplace(sorted: Float32Array, n: number, oldVal: number, newVal: number) {
  if (oldVal === newVal) return;
  let lo = 0, hi = n - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (sorted[mid] < oldVal) lo = mid + 1;
    else if (sorted[mid] > oldVal) hi = mid - 1;
    else { lo = mid; break; }
  }
  if (newVal >= oldVal) {
    while (lo < n - 1 && sorted[lo + 1] < newVal) { sorted[lo] = sorted[lo + 1]; lo++; }
    sorted[lo] = newVal;
  } else {
    while (lo > 0 && sorted[lo - 1] > newVal) { sorted[lo] = sorted[lo - 1]; lo--; }
    sorted[lo] = newVal;
  }
}

async function split(channels: Float32Array[], sr: number, onProgress: (done: number) => void = () => {}) {
  const L = channels[0];
  const R = channels[1] || channels[0];
  const len = L.length;
  const fft = DSP.makeFFT(N);
  const win = new Float64Array(N);
  for (let i = 0; i < N; i++) win[i] = Math.sqrt(0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N));
  const F = Math.ceil(len / HOP) + 1;
  const LR = new Float32Array(F * K), LI = new Float32Array(F * K);
  const RR = new Float32Array(F * K), RI = new Float32Array(F * K);
  const MAG = new Float32Array(F * K);
  const re = new Float64Array(N), im = new Float64Array(N);

  // mono check: how much is different between left and right?
  let side = 0, mid = 0;
  for (let i = 0; i < len; i += 7) { const a = L[i], b = R[i]; side += (a - b) * (a - b); mid += (a + b) * (a + b); }
  const mono = side < mid * 0.004;

  // ---- forward STFT (left + right packed into one complex FFT)
  let t0 = performance.now();
  for (let f = 0; f < F; f++) {
    const start = f * HOP - N / 2;
    for (let n = 0; n < N; n++) {
      const idx = start + n;
      const ok = idx >= 0 && idx < len;
      re[n] = ok ? L[idx] * win[n] : 0;
      im[n] = ok ? R[idx] * win[n] : 0;
    }
    fft(re, im, false);
    const o = f * K;
    for (let k = 0; k < K; k++) {
      const m = (N - k) % N;
      const zr = re[k], zi = im[k], cr = re[m], ci = -im[m];
      const lr = (zr + cr) / 2, li = (zi + ci) / 2;
      const rr = (zi - ci) / 2, ri = -(zr - cr) / 2;
      LR[o + k] = lr; LI[o + k] = li; RR[o + k] = rr; RI[o + k] = ri;
      MAG[o + k] = Math.hypot(lr, li) + Math.hypot(rr, ri);
    }
    if (performance.now() - t0 > 12) { onProgress(0.25 * (f / F)); await yieldUI(); t0 = performance.now(); }
  }

  // ---- median filter across time (harmonic) using a sliding sorted window per column
  const HM = new Float32Array(F * K);
  const sorted = new Float32Array(MED);
  const h = MED >> 1;
  const maxF = F - 1, maxK = K - 1;
  for (let k = 0; k < K; k++) {
    for (let j = -h; j <= h; j++) {
      const ff = j < 0 ? 0 : j > maxF ? maxF : j;
      slideInsert(sorted, j + h, MAG[ff * K + k]);
    }
    HM[k] = sorted[h];
    for (let f = 1; f < F; f++) {
      const remF = f - h - 1;
      const addF = f + h;
      const oldVal = MAG[(remF < 0 ? 0 : remF > maxF ? maxF : remF) * K + k];
      const newVal = MAG[(addF < 0 ? 0 : addF > maxF ? maxF : addF) * K + k];
      slideReplace(sorted, MED, oldVal, newVal);
      HM[f * K + k] = sorted[h];
    }
    if (performance.now() - t0 > 12) { onProgress(0.25 + 0.5 * (k / K)); await yieldUI(); t0 = performance.now(); }
  }

  // ---- masks -> 3 stems by inverse STFT, 4th is the remainder (percussive median computed per frame)
  const binHz = sr / N;
  const wb = new Float32Array(K), wv = new Float32Array(K);
  for (let k = 0; k < K; k++) {
    const hz = k * binHz;
    wb[k] = hz < 100 ? 1 : hz > 220 ? 0 : (220 - hz) / 120;
    wv[k] = hz < 150 ? 0 : hz < 300 ? (hz - 150) / 150 : hz < 7000 ? 1 : hz < 12000 ? 1 - ((hz - 7000) / 5000) * 0.6 : 0.4;
  }
  const names = ['drums', 'bass', 'vocals'];
  const out: Record<string, Float32Array[]> = {};
  names.forEach((n) => (out[n] = [new Float32Array(len), new Float32Array(len)]));
  const wsum = new Float32Array(len);
  const mask = names.map(() => new Float32Array(K));
  const pm = new Float32Array(K);

  for (let f = 0; f < F; f++) {
    const o = f * K;
    for (let j = -h; j <= h; j++) {
      const kk = j < 0 ? 0 : j > maxK ? maxK : j;
      slideInsert(sorted, j + h, MAG[o + kk]);
    }
    pm[0] = sorted[h];
    for (let k = 1; k < K; k++) {
      const remK = k - h - 1;
      const addK = k + h;
      const oldVal = MAG[o + (remK < 0 ? 0 : remK > maxK ? maxK : remK)];
      const newVal = MAG[o + (addK < 0 ? 0 : addK > maxK ? maxK : addK)];
      slideReplace(sorted, MED, oldVal, newVal);
      pm[k] = sorted[h];
    }
    for (let k = 0; k < K; k++) {
      const hh = HM[o + k], pp = pm[k];
      const mH = (hh * hh) / (hh * hh + pp * pp + 1e-12);
      const mP = 1 - mH;
      let c = 0;
      if (!mono) {
        const lr = LR[o + k], li = LI[o + k], rr = RR[o + k], ri = RI[o + k];
        const den = lr * lr + li * li + rr * rr + ri * ri + 1e-12;
        c = Math.max(0, (2 * (lr * rr + li * ri)) / den);
        c = c * c * c * c * c * c;
      }
      mask[0][k] = mP;
      mask[1][k] = mH * wb[k];
      mask[2][k] = mH * (1 - wb[k]) * wv[k] * c;
    }
    const start = f * HOP - N / 2;
    for (let s = 0; s < names.length; s++) {
      const mk = mask[s];
      if (s === 2 && mono) continue;
      // rebuild the full spectrum of (Lstem + i*Rstem)
      for (let k = 0; k < K; k++) {
        const g = mk[k];
        const lr = LR[o + k] * g, li = LI[o + k] * g, rr = RR[o + k] * g, ri = RI[o + k] * g;
        re[k] = lr - ri; im[k] = li + rr;
        if (k > 0 && k < N / 2) { const m = N - k; re[m] = lr + ri; im[m] = -li + rr; }
      }
      fft(re, im, true);
      const dl = out[names[s]][0], dr = out[names[s]][1];
      for (let n = 0; n < N; n++) {
        const idx = start + n;
        if (idx < 0 || idx >= len) continue;
        dl[idx] += re[n] * win[n];
        dr[idx] += im[n] * win[n];
      }
    }
    for (let n = 0; n < N; n++) {
      const idx = start + n;
      if (idx >= 0 && idx < len) wsum[idx] += win[n] * win[n];
    }
    if (performance.now() - t0 > 12) { onProgress(0.75 + 0.25 * (f / F)); await yieldUI(); t0 = performance.now(); }
  }
  const music = [new Float32Array(len), new Float32Array(len)];
  for (let i = 0; i < len; i++) {
    const w = wsum[i] > 1e-6 ? 1 / wsum[i] : 0;
    for (let c = 0; c < 2; c++) {
      let rest = (c ? R : L)[i];
      for (const n of names) { out[n][c][i] *= w; rest -= out[n][c][i]; }
      music[c][i] = rest;
    }
  }
  onProgress(1);
  return { drums: out.drums, bass: out.bass, vocals: out.vocals, music, mono };
}

const CrateStems = { split, NAMES: ['drums', 'bass', 'vocals', 'music'] };
export default CrateStems;
