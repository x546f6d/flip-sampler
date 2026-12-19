// FLIP Sampler — DSP helpers (time-stretch, resample, chop detection, WAV + ZIP writers)
// Bundled into content.js by esbuild.

const getChannels = (buf) => {
  const out = [];
  for (let c = 0; c < buf.numberOfChannels; c++) out.push(buf.getChannelData(c));
  return out;
};

function makeBuffer(ctx, channels, sampleRate) {
  const len = Math.max(1, channels[0].length);
  const b = ctx.createBuffer(channels.length, len, sampleRate);
  channels.forEach((d, i) => b.copyToChannel(d, i));
  return b;
}

// Copy a region [start, end) in samples, returns Float32Array[]
function slice(channels, start, end) {
  start = Math.max(0, Math.floor(start));
  end = Math.min(channels[0].length, Math.floor(end));
  return channels.map((d) => d.slice(start, Math.max(start + 1, end)));
}

// Linear-interpolation resample. rate > 1 => shorter + higher pitch (vinyl speed-up)
function resample(channels, rate) {
  if (Math.abs(rate - 1) < 1e-4) return channels.map((d) => d.slice());
  const inLen = channels[0].length;
  const outLen = Math.max(1, Math.floor(inLen / rate));
  return channels.map((d) => {
    const o = new Float32Array(outLen);
    for (let i = 0; i < outLen; i++) {
      const p = i * rate;
      const i0 = p | 0;
      const f = p - i0;
      const a = d[i0] || 0;
      const b = i0 + 1 < inLen ? d[i0 + 1] : a;
      o[i] = a + (b - a) * f;
    }
    return o;
  });
}

// WSOLA time-stretch. factor = outputLength / inputLength (2 = twice as long, same pitch)
// Gives the page a breath every ~12 ms so YouTube never stutters while it works.
// isStale() lets a newer slider move cancel this job early. Resolves to null if cancelled.
const wsolaAsync = (channels, factor, sampleRate, isStale = () => false) => runSliced(wsolaGen(channels, factor, sampleRate), isStale);
function* wsolaGen(channels, factor, sampleRate) {
  if (Math.abs(factor - 1) < 1e-4) return channels.map((d) => d.slice());
  const N = sampleRate > 60000 ? 4096 : 2048; // frame
  const Hs = N >> 1; // synthesis hop
  const Ha = Hs / factor; // analysis hop
  const tol = N >> 2; // search tolerance (samples)
  const inLen = channels[0].length;
  const outLen = Math.max(1, Math.floor(inLen * factor));

  // mono, decimated by 4 for fast correlation search
  const D = 4;
  const mono = new Float32Array(Math.ceil(inLen / D));
  for (let i = 0; i < mono.length; i++) {
    let s = 0;
    for (const ch of channels) s += ch[i * D] || 0;
    mono[i] = s;
  }
  const win = new Float32Array(N);
  for (let i = 0; i < N; i++) win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N);

  const out = channels.map(() => new Float32Array(outLen + N));
  const wsum = new Float32Array(outLen + N);
  const frames = Math.ceil(outLen / Hs);
  const targetBuf = new Float32Array(256);
  let prev = 0;
  const L = (N >> 1) / D; // correlation length in decimated samples
  const corrAt = (a, b) => {
    let s = 0;
    for (let i = 0; i < L; i++) s += (mono[a + i] || 0) * (mono[b + i] || 0);
    return s;
  };

  for (let k = 0; k < frames; k++) {
    const ideal = Math.round(k * Ha);
    let start = ideal;
    if (k > 0) {
      const target = prev + Hs; // natural continuation of the previous frame
      let best = -Infinity;
      let bestPos = ideal;
      const lo = Math.max(0, ideal - tol);
      const hi = Math.min(inLen - 1, ideal + tol);
      const tD = Math.floor(target / D);
      for (let p = lo; p <= hi; p += D) {
        const c = corrAt(Math.floor(p / D), tD);
        if (c > best) { best = c; bestPos = p; }
      }
      // refine at full rate (mono sum, short window)
      const refLen = Math.max(0, Math.min(256, inLen - target));
      for (let i = 0; i < refLen; i++) {
        let b = 0;
        for (const ch of channels) b += ch[target + i];
        targetBuf[i] = b;
      }
      let best2 = -Infinity;
      let refined = bestPos;
      for (let p = Math.max(0, bestPos - D); p <= Math.min(inLen - 1, bestPos + D); p++) {
        const lim = Math.min(refLen, inLen - p);
        let s = 0;
        for (let i = 0; i < lim; i++) {
          let a = 0;
          for (const ch of channels) a += ch[p + i];
          s += a * targetBuf[i];
        }
        if (s > best2) { best2 = s; refined = p; }
      }
      start = refined;
    }
    const o = k * Hs;
    const copyLen = Math.max(0, Math.min(N, inLen - start));
    for (let c = 0; c < channels.length; c++) {
      const src = channels[c];
      const dst = out[c];
      for (let i = 0; i < copyLen; i++) dst[o + i] += src[start + i] * win[i];
    }
    for (let i = 0; i < copyLen; i++) wsum[o + i] += win[i];
    prev = start;
    if ((k & 15) === 15) yield;
  }
  return out.map((d) => {
    const r = new Float32Array(outLen);
    for (let i = 0; i < outLen; i++) r[i] = wsum[i] > 1e-3 ? d[i] / wsum[i] : d[i];
    return r;
  });
}

function reverse(channels) {
  return channels.map((d) => d.slice().reverse());
}

function fadeEdges(channels, sampleRate, ms = 3) {
  const n = Math.min(Math.floor((sampleRate * ms) / 1000), channels[0].length >> 1);
  for (const d of channels) {
    for (let i = 0; i < n; i++) {
      const g = i / n;
      d[i] *= g;
      d[d.length - 1 - i] *= g;
    }
  }
  return channels;
}

// Trim leading/trailing silence (threshold in linear amplitude)
function trimSilence(channels, sampleRate, thresh = 0.003) {
  const len = channels[0].length;
  let a = 0, b = len - 1;
  const loud = (i) => channels.some((d) => Math.abs(d[i]) > thresh);
  while (a < len && !loud(a)) a++;
  while (b > a && !loud(b)) b--;
  if (b <= a) return null;
  const pad = Math.floor(sampleRate * 0.005);
  return slice(channels, Math.max(0, a - pad), Math.min(len, b + pad));
}

// Simple onset detector -> up to `count` markers as fractions (0..1) of the region
function detectTransients(channels, sampleRate, count = 7) {
  const len = channels[0].length;
  const hop = 256;
  const frames = Math.floor(len / hop);
  if (frames < 8) return [];
  const env = new Float32Array(frames);
  let prevX = 0;
  for (let f = 0; f < frames; f++) {
    let e = 0;
    for (let i = f * hop; i < (f + 1) * hop; i++) {
      let x = 0;
      for (const d of channels) x += d[i];
      const hp = x - prevX; // crude high-pass emphasises attacks
      prevX = x;
      e += hp * hp;
    }
    env[f] = Math.log(1e-9 + e);
  }
  const flux = new Float32Array(frames);
  for (let f = 1; f < frames; f++) flux[f] = Math.max(0, env[f] - env[f - 1]);
  const W = 6;
  const minGap = Math.max(4, Math.floor(frames / (count * 2.6)));
  const peaks = [];
  for (let f = 2; f < frames - 1; f++) {
    let isMax = true;
    for (let j = Math.max(0, f - W); j <= Math.min(frames - 1, f + W); j++) {
      if (flux[j] > flux[f]) { isMax = false; break; }
    }
    if (isMax && flux[f] > 0.5) peaks.push({ f, s: flux[f] * (env[f] + 25) });
  }
  peaks.sort((a, b) => b.s - a.s);
  const chosen = [];
  for (const p of peaks) {
    if (p.f < frames * 0.02 || p.f > frames * 0.96) continue;
    if (chosen.every((c) => Math.abs(c - p.f) >= minGap)) chosen.push(p.f);
    if (chosen.length >= count) break;
  }
  return chosen.sort((a, b) => a - b).map((f) => Math.max(0.001, (f * hop - sampleRate * 0.004) / len));
}

// Waveform peaks for drawing: returns [min,max] per column
function peaks(channels, cols, start = 0, end = channels[0].length) {
  const out = new Float32Array(cols * 2);
  const span = (end - start) / cols;
  for (let c = 0; c < cols; c++) {
    let mn = 1, mx = -1;
    const a = Math.floor(start + c * span);
    const b = Math.max(a + 1, Math.floor(start + (c + 1) * span));
    const step = Math.max(1, Math.floor((b - a) / 400));
    for (let i = a; i < b; i += step) {
      let v = 0;
      for (const d of channels) v += d[i] || 0;
      v /= channels.length;
      if (v < mn) mn = v;
      if (v > mx) mx = v;
    }
    out[c * 2] = mn;
    out[c * 2 + 1] = mx;
  }
  return out;
}

// ---- WAV (16-bit PCM, TPDF dither) ----
function encodeWav(channels, sampleRate) {
  const nCh = channels.length;
  const len = channels[0].length;
  const dataBytes = len * nCh * 2;
  const buf = new ArrayBuffer(44 + dataBytes);
  const v = new DataView(buf);
  const str = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  str(0, 'RIFF'); v.setUint32(4, 36 + dataBytes, true); str(8, 'WAVE');
  str(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, nCh, true);
  v.setUint32(24, sampleRate, true); v.setUint32(28, sampleRate * nCh * 2, true);
  v.setUint16(32, nCh * 2, true); v.setUint16(34, 16, true);
  str(36, 'data'); v.setUint32(40, dataBytes, true);
  let o = 44;
  for (let i = 0; i < len; i++) {
    for (let c = 0; c < nCh; c++) {
      const dither = (Math.random() - Math.random()) / 32768;
      let s = Math.max(-1, Math.min(1, channels[c][i] + dither));
      v.setInt16(o, s < 0 ? s * 32768 : s * 32767, true);
      o += 2;
    }
  }
  return new Uint8Array(buf);
}

// ---- ZIP (store, no compression) ----
const crcTable = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = crcTable[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function makeZip(files) {
  // files: [{name, data: Uint8Array}]
  const enc = new TextEncoder();
  const parts = [];
  const central = [];
  let offset = 0;
  for (const f of files) {
    const name = enc.encode(f.name);
    const crc = crc32(f.data);
    const h = new DataView(new ArrayBuffer(30));
    h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true);
    h.setUint16(8, 0, true); h.setUint16(10, 0, true); h.setUint16(12, 0x21, true);
    h.setUint32(14, crc, true); h.setUint32(18, f.data.length, true); h.setUint32(22, f.data.length, true);
    h.setUint16(26, name.length, true); h.setUint16(28, 0, true);
    parts.push(new Uint8Array(h.buffer), name, f.data);
    const cd = new DataView(new ArrayBuffer(46));
    cd.setUint32(0, 0x02014b50, true); cd.setUint16(4, 20, true); cd.setUint16(6, 20, true);
    cd.setUint16(8, 0x0800, true); cd.setUint16(10, 0, true); cd.setUint16(12, 0, true); cd.setUint16(14, 0x21, true);
    cd.setUint32(16, crc, true); cd.setUint32(20, f.data.length, true); cd.setUint32(24, f.data.length, true);
    cd.setUint16(28, name.length, true); cd.setUint32(42, offset, true);
    central.push(new Uint8Array(cd.buffer), name);
    offset += 30 + name.length + f.data.length;
  }
  const cdSize = central.reduce((s, p) => s + p.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true);
  end.setUint32(12, cdSize, true); end.setUint32(16, offset, true);
  return new Blob([...parts, ...central, new Uint8Array(end.buffer)], { type: 'application/zip' });
}


// In-place iterative radix-2 complex FFT. Returns fn(re, im, inverse)
// onsets for groove analysis: spectral flux (frame 1024, hop 128 = ~3 ms steps) with an adaptive threshold.
// Returns times in seconds (all hits share the same small detection delay) and strengths.
function onsets(channels: Float32Array[], sr: number, maxSeconds = 40): { t: number; s: number }[] {
  const L = channels[0], R = channels[1] || L;
  const len = Math.min(L.length, Math.round(maxSeconds * sr));
  const N = 1024, H = 128, K = N / 2;
  const frames = Math.floor((len - N) / H);
  if (frames < 8) return [];
  const fft = makeFFT(N);
  const win = new Float32Array(N);
  for (let i = 0; i < N; i++) win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N);
  const re = new Float64Array(N), im = new Float64Array(N);
  let prev = new Float32Array(K), cur = new Float32Array(K);
  const flux = new Float32Array(frames);
  for (let f = 0; f < frames; f++) {
    const o = f * H;
    for (let i = 0; i < N; i++) { re[i] = (L[o + i] + R[o + i]) * 0.5 * win[i]; im[i] = 0; }
    fft(re, im, false);
    let sum = 0;
    for (let k = 1; k < K; k++) {
      cur[k] = Math.log(1 + 100 * Math.hypot(re[k], im[k]));
      const d = cur[k] - prev[k];
      if (d > 0) sum += d;
    }
    flux[f] = f ? sum : 0;
    const t = prev; prev = cur; cur = t;
  }
  const out = [];
  const minGap = Math.round((0.045 * sr) / H);
  let peak = 0;
  for (let f = 0; f < frames; f++) peak = Math.max(peak, flux[f]);
  for (let f = 1; f < frames - 1; f++) {
    if (flux[f] < flux[f - 1] || flux[f] < flux[f + 1]) continue;
    // adaptive threshold: local mean of the neighbourhood, plus a floor relative to the loudest hit
    let m = 0, n = 0;
    for (let j = Math.max(0, f - 12); j <= Math.min(frames - 1, f + 12); j++) { m += flux[j]; n++; }
    if (flux[f] < (m / n) * 1.4 + peak * 0.12) continue;
    const a = flux[f - 1], b = flux[f], c = flux[f + 1];
    const off = (a - c) / (2 * (a - 2 * b + c) || 1); // parabolic peak
    const t = ((f + Math.max(-0.5, Math.min(0.5, off))) * H + N / 2) / sr;
    if (out.length && (t - out[out.length - 1].t) * sr / H < minGap) {
      if (b > out[out.length - 1].s) out[out.length - 1] = { t, s: b };
      continue;
    }
    out.push({ t, s: b });
  }
  return out;
}
// ---- HQ time-stretch: phase vocoder with identity phase locking (Laroche & Dolson). Cleaner than WSOLA on
// chords, pads and vocals (no warble), with a phase reset on attacks so drums stay sharp. Stereo shares one
// set of phases (taken from the mid) so the stereo image doesn't smear.
const princ = (x: number) => x - 2 * Math.PI * Math.round(x / (2 * Math.PI));
function* pvGen(channels: Float32Array[], factor: number, sr: number) {
  if (Math.abs(factor - 1) < 1e-4) return channels.map((d) => d.slice());
  const N = sr > 60000 ? 4096 : 2048, K = N / 2 + 1;
  const Hs = N / 4, Ha = Hs / factor;
  const C = channels.length, inLen = channels[0].length;
  const outLen = Math.max(1, Math.floor(inLen * factor));
  const out = Array.from({ length: C }, () => new Float32Array(outLen + N));
  const win = new Float32Array(N);
  for (let i = 0; i < N; i++) win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N);
  const fft = makeFFT(N);
  const re = Array.from({ length: C }, () => new Float64Array(N)), im = Array.from({ length: C }, () => new Float64Array(N));
  let mag = new Float64Array(K), prevMag = new Float64Array(K);
  const ph = new Float64Array(K), prevPh = new Float64Array(K), synPh = new Float64Array(K);
  const rotCos = new Float64Array(K), rotSin = new Float64Array(K);
  const peakOf = new Int32Array(K);
  const peaks: number[] = [];
  let fluxAvg = 0, first = true, taPrev = 0;
  const frames = Math.ceil(outLen / Hs) + 1;
  for (let m = 0; m < frames; m++) {
    const ta = Math.round(m * Ha) - N / 2, ts = m * Hs - N / 2;
    for (let c = 0; c < C; c++) {
      const d = channels[c], r = re[c], q = im[c];
      for (let i = 0; i < N; i++) { const j = ta + i; r[i] = j >= 0 && j < inLen ? d[j] * win[i] : 0; q[i] = 0; }
      fft(r, q, false);
    }
    let flux = 0, total = 0;
    for (let k = 0; k < K; k++) {
      let mr = 0, mi = 0;
      for (let c = 0; c < C; c++) { mr += re[c][k]; mi += im[c][k]; }
      mag[k] = Math.hypot(mr, mi); ph[k] = Math.atan2(mi, mr);
      const d = mag[k] - prevMag[k]; if (d > 0) flux += d;
      total += mag[k];
    }
    // an attack: a big share of the spectrum is new, much more than usual
    const nf = flux / (total + 1e-9);
    const attack = !first && nf > 0.3 && nf > 3 * fluxAvg;
    fluxAvg = first ? nf : fluxAvg * 0.8 + nf * 0.2;
    const hop = first ? Ha : (ta - taPrev) || Ha; // the real analysis hop (positions are rounded)
    taPrev = ta;
    if (first || attack) {
      for (let k = 0; k < K; k++) synPh[k] = ph[k]; // phase reset: keeps transients crisp
    } else {
      // peaks of the spectrum: each bin is locked to the nearest peak's phase advance
      peaks.length = 0;
      for (let k = 1; k < K - 1; k++) if (mag[k] > mag[k - 1] && mag[k] >= mag[k + 1]) peaks.push(k);
      if (!peaks.length) peaks.push(0);
      let pi = 0;
      for (let k = 0; k < K; k++) {
        while (pi < peaks.length - 1 && Math.abs(peaks[pi + 1] - k) <= Math.abs(peaks[pi] - k)) pi++;
        peakOf[k] = peaks[pi];
      }
      for (const p of peaks) {
        const omega = (2 * Math.PI * p) / N;
        const dev = princ(ph[p] - prevPh[p] - omega * hop);
        synPh[p] = synPh[p] + Hs * (omega + dev / hop);
      }
      for (let k = 0; k < K; k++) { const p = peakOf[k]; if (p !== k) synPh[k] = synPh[p] + (ph[k] - ph[p]); }
    }
    for (let k = 0; k < K; k++) {
      const rot = synPh[k] - ph[k];
      rotCos[k] = Math.cos(rot);
      rotSin[k] = Math.sin(rot);
      prevPh[k] = ph[k];
    }
    const tmpMag = prevMag; prevMag = mag; mag = tmpMag;
    first = false;
    for (let c = 0; c < C; c++) {
      const r = re[c], q = im[c];
      for (let k = 0; k < K; k++) {
        const cs = rotCos[k], sn = rotSin[k];
        const a = r[k], b = q[k];
        r[k] = a * cs - b * sn; q[k] = a * sn + b * cs;
        if (k > 0 && k < N / 2) { r[N - k] = r[k]; q[N - k] = -q[k]; }
      }
      fft(r, q, true);
      const o = out[c];
      // hann analysis + hann synthesis at N/4 hop sums to 1.5
      for (let i = 0; i < N; i++) { const j = ts + i; if (j >= 0 && j < o.length) o[j] += r[i] * win[i] / 1.5; }
    }
    if (m % 24 === 23) yield;
  }
  return out.map((o) => o.subarray(0, outLen).slice());
}
// ---- formants: after a pitch change, put the original spectral envelope (vowel colour) back, or move it by
// `shift` semitones on its own. Envelopes are cepstrally smoothed log spectra of the mid signal.
function* formantGen(outCh: Float32Array[], refCh: Float32Array[], sr: number, shift: number) {
  const N = sr > 60000 ? 4096 : 2048, K = N / 2 + 1, H = N / 4;
  const C = outCh.length, len = outCh[0].length, refLen = refCh[0].length;
  const fft = makeFFT(N);
  const win = new Float32Array(N);
  for (let i = 0; i < N; i++) win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N);
  const Q = Math.max(12, Math.round(sr * 0.0018)); // lifter: keeps the envelope (formants), drops harmonics of voices up to ~550 Hz
  const cr = new Float64Array(N), ci = new Float64Array(N);
  const envOf = (src: Float32Array[], at: number, envOut: Float64Array, spec?: { re: Float64Array[]; im: Float64Array[] }) => {
    const L = src.length;
    if (spec) {
      for (let c = 0; c < L; c++) {
        const r = spec.re[c], q = spec.im[c], d = src[c];
        for (let i = 0; i < N; i++) { const j = at + i; r[i] = j >= 0 && j < d.length ? d[j] * win[i] : 0; q[i] = 0; }
        fft(r, q, false);
      }
      for (let k = 0; k < N; k++) {
        let mr = 0, mi = 0;
        for (let c = 0; c < L; c++) { mr += spec.re[c][k]; mi += spec.im[c][k]; }
        cr[k] = Math.log(Math.hypot(mr / L, mi / L) + 1e-9); ci[k] = 0;
      }
    } else {
      for (let i = 0; i < N; i++) { const j = at + i; let v = 0; if (j >= 0 && j < src[0].length) for (let c = 0; c < L; c++) v += src[c][j]; cr[i] = (v / L) * win[i]; ci[i] = 0; }
      fft(cr, ci, false);
      for (let k = 0; k < N; k++) { cr[k] = Math.log(Math.hypot(cr[k], ci[k]) + 1e-9); ci[k] = 0; }
    }
    fft(cr, ci, true); // real cepstrum
    for (let k = 0; k < N; k++) { if (k > Q && k < N - Q) cr[k] = 0; ci[k] = 0; }
    fft(cr, ci, false);
    for (let k = 0; k < K; k++) envOut[k] = cr[k]; // smoothed log magnitude
  };
  const out = Array.from({ length: C }, () => new Float32Array(len + N));
  const spec = { re: Array.from({ length: C }, () => new Float64Array(N)), im: Array.from({ length: C }, () => new Float64Array(N)) };
  const eOut = new Float64Array(K), eRef = new Float64Array(K), gain = new Float64Array(K);
  const ratio = Math.pow(2, shift / 12);
  const frames = Math.ceil(len / H) + 1;
  for (let m = 0; m < frames; m++) {
    const at = m * H - N / 2;
    envOf(outCh, at, eOut, spec);
    envOf(refCh, Math.round(((at + N / 2) * refLen) / len) - N / 2, eRef); // same moment in the original
    for (let k = 0; k < K; k++) {
      const fk = k / ratio, k0 = Math.floor(fk), fr = fk - k0;
      const target = k0 + 1 < K ? eRef[k0] * (1 - fr) + eRef[k0 + 1] * fr : eRef[K - 1];
      gain[k] = Math.exp(Math.max(-2.3, Math.min(2.3, target - eOut[k]))); // at most ±20 dB
    }
    for (let c = 0; c < C; c++) {
      const r = spec.re[c], q = spec.im[c];
      for (let k = 0; k < K; k++) {
        const g = gain[k];
        r[k] *= g; q[k] *= g;
        if (k > 0 && k < N / 2) { r[N - k] = r[k]; q[N - k] = -q[k]; }
      }
      fft(r, q, true);
      const o = out[c];
      for (let i = 0; i < N; i++) { const j = at + i; if (j >= 0 && j < o.length) o[j] += r[i] * win[i] / 1.5; }
    }
    if (m % 12 === 11) yield;
  }
  return out.map((o) => o.subarray(0, len).slice());
}
async function runSliced<T>(g: Generator<undefined, T, undefined>, isStale: () => boolean): Promise<T | null> {
  let t0 = performance.now();
  let r = g.next();
  while (!r.done) {
    if (performance.now() - t0 > 12) {
      await new Promise((res) => setTimeout(res, 0));
      if (isStale()) return null;
      t0 = performance.now();
    }
    r = g.next();
  }
  return r.value;
}
const pvAsync = (channels: Float32Array[], factor: number, sr: number, isStale = () => false) => runSliced(pvGen(channels, factor, sr), isStale);
const formantAsync = (outCh: Float32Array[], refCh: Float32Array[], sr: number, shift: number, isStale = () => false) => runSliced(formantGen(outCh, refCh, sr, shift), isStale);
function makeFFT(N) {
  const bits = Math.round(Math.log2(N));
  const rev = new Uint32Array(N);
  for (let i = 0; i < N; i++) {
    let r = 0;
    for (let b = 0; b < bits; b++) r |= ((i >> b) & 1) << (bits - 1 - b);
    rev[i] = r;
  }
  const cos = new Float64Array(N / 2), sin = new Float64Array(N / 2);
  for (let i = 0; i < N / 2; i++) { cos[i] = Math.cos((2 * Math.PI * i) / N); sin[i] = Math.sin((2 * Math.PI * i) / N); }
  return function fft(re, im, inverse) {
    for (let i = 0; i < N; i++) {
      const j = rev[i];
      if (j > i) {
        let t = re[i]; re[i] = re[j]; re[j] = t;
        t = im[i]; im[i] = im[j]; im[j] = t;
      }
    }
    const sg = inverse ? -1 : 1;
    for (let size = 2; size <= N; size <<= 1) {
      const half = size >> 1, step = N / size;
      for (let i = 0; i < N; i += size) {
        for (let j = i, k = 0; j < i + half; j++, k += step) {
          const c = cos[k], s = sg * sin[k];
          const xr = re[j + half], xi = im[j + half];
          const tr = xr * c + xi * s;
          const ti = xi * c - xr * s;
          re[j + half] = re[j] - tr; im[j + half] = im[j] - ti;
          re[j] += tr; im[j] += ti;
        }
      }
    }
    if (inverse) for (let i = 0; i < N; i++) { re[i] /= N; im[i] /= N; }
  };
}


// ---- read a ZIP we wrote (stored entries, sizes in local headers)
function readZip(bytes) {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const dec = new TextDecoder();
  const out = Object.create(null);
  let o = 0;
  while (o + 30 <= bytes.length && v.getUint32(o, true) === 0x04034b50) {
    const flags = v.getUint16(o + 6, true);
    const method = v.getUint16(o + 8, true);
    const crc = v.getUint32(o + 14, true);
    const size = v.getUint32(o + 18, true);
    const nameLen = v.getUint16(o + 26, true), extra = v.getUint16(o + 28, true);
    const start = o + 30 + nameLen + extra;
    if (flags & 0x08) throw new Error('Streamed zip entries are not supported');
    if (method !== 0) throw new Error('Compressed zip entries are not supported');
    if (start + size > bytes.length) throw new Error('Truncated zip file');
    const name = dec.decode(bytes.subarray(o + 30, o + 30 + nameLen));
    const data = bytes.subarray(start, start + size);
    if (crc32(data) !== crc) throw new Error(`Corrupt zip entry (${name})`);
    out[name] = data;
    o = start + size;
  }
  return out;
}

// ---- Standard MIDI file. tracks: [{name, ch, program, notes:[{t, d, n, v}]}] (t/d in beats)
function makeMidi(bpm, tracks, totalBeats) {
  const PPQ = 480;
  const vlq = (n) => { n = Math.max(0, Math.round(n)); const b = [n & 0x7f]; while ((n >>>= 7)) b.unshift((n & 0x7f) | 0x80); return b; };
  const str = (s) => [...s].map((c) => c.charCodeAt(0) & 0x7f);
  const chunk = (bytes) => { const l = bytes.length; return [...str('MTrk'), (l >>> 24) & 255, (l >>> 16) & 255, (l >>> 8) & 255, l & 255, ...bytes]; };
  const us = Math.round(60000000 / bpm);
  const out = [chunk([0, 0xff, 0x51, 3, (us >> 16) & 255, (us >> 8) & 255, us & 255, 0, 0xff, 0x58, 4, 4, 2, 24, 8, 0, 0xff, 0x2f, 0])];
  for (const tr of tracks) {
    const raw = tr.notes.map((n) => {
      const on = Math.max(0, Math.round(n.t * PPQ));
      const off = Math.max(on + 1, Math.round((n.t + n.d) * PPQ));
      const vel = Math.max(1, Math.min(127, Math.round(n.v * 127)));
      return { n: n.n, on, off, vel };
    }).sort((a, b) => a.on - b.on || a.n - b.n);
    const notes: { n: number; on: number; off: number; vel: number }[] = [];
    const active = new Map<number, { n: number; on: number; off: number; vel: number }>();
    for (const cur of raw) {
      const prev = active.get(cur.n);
      if (prev && prev.on === cur.on) {
        prev.vel = Math.max(prev.vel, cur.vel);
        prev.off = Math.max(prev.off, cur.off);
        continue;
      }
      if (prev && prev.off > cur.on) prev.off = Math.max(prev.on + 1, cur.on);
      active.set(cur.n, cur);
      notes.push(cur);
    }
    const ev = [];
    for (const cur of notes) ev.push([cur.on, 0x90 | tr.ch, cur.n, cur.vel], [cur.off, 0x80 | tr.ch, cur.n, 0]);
    ev.sort((a, b) => a[0] - b[0] || (a[1] & 0xf0) - (b[1] & 0xf0));
    const bytes = [0, 0xff, 0x03, tr.name.length, ...str(tr.name)];
    if (tr.program != null) bytes.push(0, 0xc0 | tr.ch, tr.program);
    let last = 0;
    ev.forEach(([t, st, n, vv]) => { bytes.push(...vlq(t - last), st, n, vv); last = t; });
    bytes.push(...vlq(Math.max(0, totalBeats * PPQ - last)), 0xff, 0x2f, 0);
    out.push(chunk(bytes));
  }
  const hdr = [...str('MThd'), 0, 0, 0, 6, 0, 1, 0, out.length, (PPQ >> 8) & 255, PPQ & 255];
  return new Uint8Array([...hdr, ...out.flat()]);
}

const toInt16 = (f) => { const o = new Int16Array(f.length); for (let i = 0; i < f.length; i++) { const s = Math.max(-1, Math.min(1, f[i])); o[i] = s < 0 ? s * 32768 : s * 32767; } return o; };
const fromInt16 = (a) => { const o = new Float32Array(a.length); for (let i = 0; i < a.length; i++) o[i] = a[i] / 32768; return o; };

// sample-and-hold sample-rate reduction (no anti-alias filter = classic grit) + bit depth
function crunch(channels, sr, rateHz, bits) {
  return channels.map((d) => {
    const o = new Float32Array(d.length);
    const step = rateHz && rateHz < sr ? rateHz / sr : 1;
    const q = bits && bits < 16 ? Math.pow(2, bits - 1) : 0;
    let acc = 1, hold = 0;
    for (let i = 0; i < d.length; i++) {
      acc += step;
      if (acc >= 1) { acc -= 1; hold = q ? Math.round(d[i] * q) / q : d[i]; }
      o[i] = hold;
    }
    return o;
  });
}

const CrateDSP = {
  getChannels, makeBuffer, slice, resample, wsolaAsync, reverse, fadeEdges, trimSilence,
  detectTransients, onsets, pvAsync, formantAsync, peaks, encodeWav, makeZip, crc32, makeFFT, readZip, makeMidi, toInt16, fromInt16, crunch,
};
export default CrateDSP;
