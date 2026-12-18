// FLIP Sampler — quick stem splitter (no AI model, runs locally in a few seconds).
// 1) STFT of left + right.  2) Harmonic/percussive separation with median filters (drums = percussive).
// 3) Harmonic lows -> bass.  4) Centre-panned harmonic mids -> vocals (needs a stereo source).
// 5) Everything left over -> music. The four stems always add back up to the original.
import DSP from './dsp';

const N = 4096, HOP = 1024, K = N / 2 + 1, MED = 17;
const yieldUI = () => new Promise((r) => setTimeout(r, 0));

function median(buf, n) {
  for (let i = 1; i < n; i++) {
    const v = buf[i];
    let j = i - 1;
    while (j >= 0 && buf[j] > v) { buf[j + 1] = buf[j]; j--; }
    buf[j + 1] = v;
  }
  return buf[n >> 1];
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
    if (f % 64 === 0) { onProgress(0.25 * (f / F)); await yieldUI(); }
  }

  // ---- median filters: across time (harmonic) and across frequency (percussive)
  const HM = new Float32Array(F * K), PM = new Float32Array(F * K);
  const buf = new Float32Array(MED);
  const h = MED >> 1;
  for (let f = 0; f < F; f++) {
    const o = f * K;
    for (let k = 0; k < K; k++) {
      for (let j = -h; j <= h; j++) {
        const ff = Math.min(F - 1, Math.max(0, f + j));
        buf[j + h] = MAG[ff * K + k];
      }
      HM[o + k] = median(buf, MED);
      for (let j = -h; j <= h; j++) {
        const kk = Math.min(K - 1, Math.max(0, k + j));
        buf[j + h] = MAG[o + kk];
      }
      PM[o + k] = median(buf, MED);
    }
    if (f % 24 === 0) { onProgress(0.25 + 0.5 * (f / F)); await yieldUI(); }
  }

  // ---- masks -> 3 stems by inverse STFT, 4th is the remainder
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

  for (let f = 0; f < F; f++) {
    const o = f * K;
    for (let k = 0; k < K; k++) {
      const hh = HM[o + k], pp = PM[o + k];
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
    if (f % 32 === 0) { onProgress(0.75 + 0.25 * (f / F)); await yieldUI(); }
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
