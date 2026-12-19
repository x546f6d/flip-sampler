import { DSP, NPADS, clamp } from '../config';
import { S } from '../state';
import { loadAudioFile, snapshot } from '../capture';
import { processSoon } from '../process';
import { padBounds } from '../voices';
import { changed } from '../projects';
import { $ } from './panel';
import { renderPads } from './pads';
import { renderPadPage } from './knobs';
import { toast, updateInfo } from './updaters';

let canvas;
let g2;
let ovc;
let g3;
const INK = '#1e2b0b';
const vw = () => S.wview[1] - S.wview[0];
const fToX = (f, w) => ((f - S.wview[0]) / vw()) * w;
const xToF = (x, w) => clamp(S.wview[0] + (x / w) * vw(), 0, 1);
const selF = (m) => S.sel[0] + m * (S.sel[1] - S.sel[0]); // chop marker -> absolute
const toSel = (f) => (f - S.sel[0]) / (S.sel[1] - S.sel[0]);
function sizeCv(cv, defH) {
  const dpr = window.devicePixelRatio || 1;
  const w = cv.clientWidth || 470;
  const h = cv.clientHeight || defH;
  if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
  return { w: cv.width, h: cv.height, dpr };
}
// nearest upward zero crossing within 5 ms: cuts start/stop without clicks
function snapF(f) {
  if (!S.snap || !S.src) return f;
  const L = S.src[0], R = S.src[1] || L;
  const len = L.length;
  const pos = Math.round(f * len);
  const win = Math.round(0.005 * S.sr);
  let best = -1, bd = Infinity, quiet = pos, qv = Infinity;
  for (let i = Math.max(1, pos - win); i < Math.min(len, pos + win); i++) {
    if (L[i - 1] + R[i - 1] <= 0 && L[i] + R[i] > 0) {
      const d = Math.abs(i - pos);
      // of the two samples around the crossing, cut at the one nearer zero
      if (d < bd) { bd = d; best = Math.abs(L[i - 1] + R[i - 1]) < Math.abs(L[i] + R[i]) ? i - 1 : i; }
    }
    const a = Math.abs(L[i] + R[i]);
    if (a < qv) { qv = a; quiet = i; }
  }
  // no crossing nearby (deep bass): use the quietest point instead
  return (best >= 0 ? best : quiet) / len;
}
export const snapMarkers = (arr: number[]) => {
  const sorted = arr.map((m) => clamp(toSel(snapF(selF(m))), 0.001, 0.999)).sort((a, b) => a - b);
  const out: number[] = [];
  for (const m of sorted) {
    if (!out.length || m - out[out.length - 1] >= 0.002) out.push(m);
  }
  return out;
};
export function setWaveView(a, b) {
  const len = S.src ? S.src[0].length : 1;
  const w = clamp(b - a, Math.min(1, Math.max(200 / len, 0.0005)), 1);
  a = clamp(a, 0, 1 - w);
  S.wview = [a, a + w];
  drawWave();
}
export const zoomAt = (f, factor) => { const nw = vw() * factor; const a = f - ((f - S.wview[0]) * nw) / vw(); setWaveView(a, a + nw); };
export function nudgeChop(dir: -1 | 1, coarse = false, endEdge = false) {
  if (!S.src) return;
  const len = S.src[0].length;
  const dt = coarse ? 0.015 : 0.003; // 3 ms fine, 15 ms with Shift
  const dfAbs = (dt * S.sr) / len;
  const selSpan = Math.max(1e-6, S.sel[1] - S.sel[0]);
  const dfSel = dfAbs / selSpan;
  const minF = (0.02 * S.sr) / len;
  const i = S.editPad;

  if (!endEdge) {
    if (i > 0 && i - 1 < S.markers.length) {
      const mIdx = i - 1;
      const lo = mIdx > 0 ? S.markers[mIdx - 1] + 0.002 : 0.002;
      const hi = mIdx < S.markers.length - 1 ? S.markers[mIdx + 1] - 0.002 : 0.998;
      if (lo > hi) return;
      const next = clamp(S.markers[mIdx] + dir * dfSel, lo, hi);
      if (Math.abs(next - S.markers[mIdx]) < 1e-7) return;
      S.markers[mIdx] = next;
      drawWave(); updateInfo(); renderPadPage(); changed();
      toast(`PAD ${i + 1} START: ${(selF(next) * len / S.sr).toFixed(3)}S`);
      return;
    }
    const abs = S.markers.map(selF);
    const next = clamp(S.sel[0] + dir * dfAbs, 0, S.sel[1] - minF);
    if (Math.abs(next - S.sel[0]) < 1e-7) return;
    S.sel[0] = next;
    S.markers = abs.filter((f) => f > S.sel[0] + 0.0005 && f < S.sel[1] - 0.0005).map(toSel);
    drawWave(); updateInfo(); processSoon();
    toast(`START: ${(next * len / S.sr).toFixed(3)}S`);
    return;
  }

  if (i < S.markers.length) {
    const lo = i > 0 ? S.markers[i - 1] + 0.002 : 0.002;
    const hi = i < S.markers.length - 1 ? S.markers[i + 1] - 0.002 : 0.998;
    if (lo > hi) return;
    const next = clamp(S.markers[i] + dir * dfSel, lo, hi);
    if (Math.abs(next - S.markers[i]) < 1e-7) return;
    S.markers[i] = next;
    drawWave(); updateInfo(); renderPadPage(); changed();
    toast(`PAD ${i + 1} END: ${(selF(next) * len / S.sr).toFixed(3)}S`);
    return;
  }
  const abs = S.markers.map(selF);
  const next = clamp(S.sel[1] + dir * dfAbs, S.sel[0] + minF, 1);
  if (Math.abs(next - S.sel[1]) < 1e-7) return;
  S.sel[1] = next;
  S.markers = abs.filter((f) => f > S.sel[0] + 0.0005 && f < S.sel[1] - 0.0005).map(toSel);
  drawWave(); updateInfo(); processSoon();
  toast(`END: ${(next * len / S.sr).toFixed(3)}S`);
}
export function drawWave() {
  if (S.view !== 'open') return;
  const { w, h, dpr } = sizeCv(canvas, 80);
  g2.clearRect(0, 0, w, h);
  drawOverview();
  if (!S.src) return;
  const len = S.src[0].length;
  const px = Math.max(2, Math.round(dpr * 2)); // chunky LCD pixels
  const cols = Math.ceil(w / px);
  const key = `${S.wview[0]}:${S.wview[1]}:${cols}`;
  if (!S.peaks || S.peaksFor !== S.src || S.peaksKey !== key) {
    S.peaks = DSP.peaks(S.src, cols, S.wview[0] * len, S.wview[1] * len);
    S.peaksFor = S.src; S.peaksKey = key;
  }
  if (!S.peakMax || S.peakMaxFor !== S.src) {
    const pk = DSP.peaks(S.src, 1024);
    let m = 0.001;
    for (let i = 0; i < pk.length; i++) m = Math.max(m, Math.abs(pk[i]));
    S.peakMax = m; S.peakMaxFor = S.src;
  }
  const x0 = fToX(S.sel[0], w), x1 = fToX(S.sel[1], w);
  g2.fillStyle = 'rgba(30,43,11,0.13)';
  g2.fillRect(x0, 0, x1 - x0, h);
  const mid = h / 2;
  const sc = (h * 0.44) / S.peakMax;
  for (let c = 0; c < cols; c++) {
    const x = c * px;
    g2.fillStyle = x >= x0 && x <= x1 ? INK : 'rgba(30,43,11,0.35)';
    const a = S.peaks[c * 2] * sc, b = S.peaks[c * 2 + 1] * sc;
    g2.fillRect(x, mid - b, px - 1, Math.max(1, b - a));
  }
  g2.font = `bold ${9 * dpr}px ui-monospace, Menlo, monospace`;
  const bounds = padBounds();
  for (let i = 0; i < bounds.length - 1; i++) {
    const fx = fToX(selF(bounds[i]), w);
    if (fx < -20 * dpr || fx > w) continue;
    g2.fillStyle = INK;
    if (i > 0) { for (let y = 0; y < h; y += 4 * dpr) g2.fillRect(fx, y, dpr, 2 * dpr); }
    const label = String(i + 1);
    g2.fillRect(fx, 0, (label.length > 1 ? 15 : 10) * dpr, 11 * dpr);
    g2.fillStyle = i === S.editPad ? '#f0d060' : '#a7c54a';
    g2.fillText(label, fx + 2 * dpr, 8.5 * dpr);
  }
  g2.fillStyle = INK;
  [x0, x1].forEach((x) => { g2.fillRect(x - dpr, 0, 2 * dpr, h); g2.fillRect(x - 3 * dpr, h - 10 * dpr, 6 * dpr, 10 * dpr); });
  const ph = S.playhead;
  if (ph && S.ctx) {
    const el = S.ctx.currentTime - ph.t0;
    if (el >= 0) {
      const span = ph.to - ph.from;
      if (span > 0) {
        let f = (el * (ph.rate || 1)) / ph.buf.duration;
        f = ph.loop ? f % span : Math.min(f, span);
        let pf = ph.from + f; // position inside the buffer being played
        if (ph.rev) pf = 1 - pf; // reversed pad buffer mirrors the processed sample
        if (S.reverse) pf = 1 - pf; // processed sample mirrors the selection
        g2.fillRect(fToX(selF(pf), w) - dpr, 0, 2.5 * dpr, h);
      }
    }
  }
  if (vw() < 0.999) {
    g2.fillStyle = 'rgba(30,43,11,0.75)';
    g2.fillText(`ZOOM ×${(1 / vw()).toFixed(vw() > 0.1 ? 1 : 0)}`, w - 70 * dpr, h - 3 * dpr);
  }
}
let ovMax = 0.001;
let ovSig = '';
function drawOverview() {
  const { w, h } = sizeCv(ovc, 12);
  if (!S.src) {
    if (ovSig !== 'empty') { g3.clearRect(0, 0, w, h); ovSig = 'empty'; }
    return;
  }
  const sig = `${S.srcVer}|${w}|${h}|${S.sel[0]}|${S.sel[1]}|${S.wview[0]}|${S.wview[1]}`;
  if (sig === ovSig && S.ovFor === S.src && S.ovPeaks && S.ovPeaks.length === w * 2) return;
  ovSig = sig;
  g3.clearRect(0, 0, w, h);
  if (!S.ovPeaks || S.ovFor !== S.src || S.ovPeaks.length !== w * 2) {
    S.ovPeaks = DSP.peaks(S.src, w);
    S.ovFor = S.src;
    ovMax = 0.001;
    for (let i = 0; i < S.ovPeaks.length; i++) ovMax = Math.max(ovMax, Math.abs(S.ovPeaks[i]));
  }
  g3.fillStyle = 'rgba(30,43,11,0.4)';
  for (let x = 0; x < w; x++) { const a = S.ovPeaks[x * 2] / ovMax, b = S.ovPeaks[x * 2 + 1] / ovMax; g3.fillRect(x, h / 2 - (b * h) / 2, 1, Math.max(1, ((b - a) * h) / 2)); }
  g3.fillStyle = 'rgba(30,43,11,0.25)';
  g3.fillRect(S.sel[0] * w, 0, (S.sel[1] - S.sel[0]) * w, h);
  g3.strokeStyle = INK;
  g3.lineWidth = 2;
  g3.strokeRect(S.wview[0] * w + 1, 1, Math.max(3, vw() * w - 2), h - 2);
}

let drag = null;
const endDrag = () => {
  if (!drag) return;
  const d = drag;
  drag = null;
  if (d.kind === 'new' && !d.moved) return;
  if (d.kind !== 'marker') processSoon(); else { changed(); renderPadPage(); }
};

export function initUiWave() {

  // ---------------- waveform on the LCD (zoom, scroll, snap)
  canvas = $('.wave');
  g2 = canvas.getContext('2d');
  ovc = $('.overview');
  g3 = ovc.getContext('2d');
  // drag-and-drop local audio files straight onto the LCD screen
  const screen = $('.lcd-screen');
  if (screen) {
    let depth = 0;
    screen.addEventListener('dragenter', (e) => {
      if (!e.dataTransfer?.types?.includes('Files')) return;
      e.preventDefault();
      depth++;
      screen.classList.add('drop');
    });
    screen.addEventListener('dragover', (e) => {
      if (!e.dataTransfer?.types?.includes('Files')) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
      screen.classList.add('drop');
    });
    screen.addEventListener('dragleave', () => {
      depth = Math.max(0, depth - 1);
      if (depth === 0) screen.classList.remove('drop');
    });
    screen.addEventListener('drop', (e) => {
      e.preventDefault();
      depth = 0;
      screen.classList.remove('drop');
      const file = e.dataTransfer?.files?.[0];
      if (file) loadAudioFile(file);
    });
  }
  // overview strip: click or drag to move the zoomed view
  ovc.addEventListener('pointerdown', (e) => {
    if (!S.src || e.button !== 0) return;
    try { ovc.setPointerCapture(e.pointerId); } catch (er) { /* synthetic */ }
    const move = (ev) => { const r = ovc.getBoundingClientRect(); const f = (ev.clientX - r.left) / r.width; setWaveView(f - vw() / 2, f + vw() / 2); };
    move(e);
    const up = () => {
      ovc.removeEventListener('pointermove', move);
      ['pointerup', 'pointercancel', 'lostpointercapture'].forEach((t) => ovc.removeEventListener(t, up));
    };
    ovc.addEventListener('pointermove', move);
    ['pointerup', 'pointercancel', 'lostpointercapture'].forEach((t) => ovc.addEventListener(t, up));
  });
  canvas.addEventListener('wheel', (e) => {
    if (!S.src) return;
    e.preventDefault();
    const r = canvas.getBoundingClientRect();
    if (e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) {
      const d = (e.shiftKey ? e.deltaY : e.deltaX) / r.width;
      setWaveView(S.wview[0] + d * vw(), S.wview[1] + d * vw());
    } else zoomAt(xToF(e.clientX - r.left, r.width), Math.exp(e.deltaY * 0.0025));
  }, { passive: false });
  canvas.addEventListener('pointerdown', (e) => {
    if (!S.src || e.button !== 0) return;
    const r = canvas.getBoundingClientRect();
    const px = e.clientX - r.left;
    const fx = xToF(px, r.width);
    const x0 = fToX(S.sel[0], r.width), x1 = fToX(S.sel[1], r.width);
    try { canvas.setPointerCapture(e.pointerId); } catch (er) { /* synthetic */ }
    const markerHit = S.markers.findIndex((m) => Math.abs(fToX(selF(m), r.width) - px) < 6);
    if (Math.abs(px - x0) < 7) drag = { kind: 'start', abs: S.markers.map(selF) };
    else if (Math.abs(px - x1) < 7) drag = { kind: 'end', abs: S.markers.map(selF) };
    else if (markerHit >= 0) drag = { kind: 'marker', i: markerHit };
    else drag = { kind: 'new', anchor: snapF(fx), startPx: px };
  });
  canvas.addEventListener('pointermove', (e) => {
    const r = canvas.getBoundingClientRect();
    const px = e.clientX - r.left;
    const fx = xToF(px, r.width);
    if (!drag) {
      if (!S.src) return;
      const x0 = fToX(S.sel[0], r.width), x1 = fToX(S.sel[1], r.width);
      const near = Math.abs(px - x0) < 7 || Math.abs(px - x1) < 7 || S.markers.some((m) => Math.abs(fToX(selF(m), r.width) - px) < 6);
      canvas.style.cursor = near ? 'ew-resize' : 'crosshair';
      return;
    }
    const minF = (0.02 * S.sr) / S.src[0].length;
    if (drag.kind === 'start' || drag.kind === 'end') {
      // moving an edge keeps chop markers where they are in the audio
      const prevLen = S.markers.length;
      if (drag.kind === 'start') S.sel[0] = clamp(snapF(fx), 0, S.sel[1] - minF);
      else S.sel[1] = clamp(snapF(fx), S.sel[0] + minF, 1);
      S.markers = drag.abs.filter((f) => f > S.sel[0] + 0.0005 && f < S.sel[1] - 0.0005).map(toSel);
      if (S.markers.length !== prevLen) renderPads();
    } else if (drag.kind === 'marker') {
      const f = toSel(snapF(fx));
      const lo = drag.i > 0 ? S.markers[drag.i - 1] + 0.002 : 0.002;
      const hi = drag.i < S.markers.length - 1 ? S.markers[drag.i + 1] - 0.002 : 0.998;
      if (lo <= hi) S.markers[drag.i] = clamp(f, lo, hi);
    } else if (drag.kind === 'new' && Math.abs(px - drag.startPx) > 3) {
      drag.moved = true;
      const f = snapF(fx);
      S.sel = [Math.min(drag.anchor, f), Math.max(drag.anchor, f)];
      if (S.sel[1] - S.sel[0] < minF) { S.sel[1] = Math.min(1, S.sel[0] + minF); S.sel[0] = Math.max(0, S.sel[1] - minF); }
      S.markers = [];
    }
    drawWave(); updateInfo();
  });
  canvas.addEventListener('pointerup', endDrag);
  canvas.addEventListener('pointercancel', endDrag);
  canvas.addEventListener('lostpointercapture', endDrag);
  canvas.addEventListener('dblclick', (e) => {
    if (!S.src) return;
    const r = canvas.getBoundingClientRect();
    const fx = snapF(xToF(e.clientX - r.left, r.width));
    if (fx <= S.sel[0] || fx >= S.sel[1]) return;
    const m = toSel(fx);
    if (m <= 0.001 || m >= 0.999 || S.markers.some((x) => Math.abs(x - m) < 0.002)) return;
    if (S.markers.length >= NPADS - 1) return toast('16 pads max. Right-click a chop to remove it.');
    snapshot();
    S.markers.push(m);
    S.markers.sort((a, b) => a - b);
    drawWave(); updateInfo(); renderPadPage(); changed();
  });
  canvas.addEventListener('contextmenu', (e) => {
    if (!S.src) return;
    const r = canvas.getBoundingClientRect();
    const px = e.clientX - r.left;
    const i = S.markers.findIndex((m) => Math.abs(fToX(selF(m), r.width) - px) < 7);
    if (i >= 0) {
      e.preventDefault();
      snapshot();
      S.markers.splice(i, 1);
      drawWave(); updateInfo(); renderPadPage(); changed();
    }
  });
}
