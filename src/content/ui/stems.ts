import { renderAI } from '../ai';
import { DSP, MAX_STEM_SECONDS, STEMS } from '../config';
import { S } from '../state';
import { stemGain, updateStemGains } from '../stems';
import { $, LED, shadow } from './panel';
import { renderStemDragChips } from './drag';

// ---------------- stems strips
const stripEls = {};
let peakCache: { forResult: any; w: number; data: Record<string, Float32Array> } | null = null;
const drawnWave: Record<string, string> = {};
const drawnFor: Record<string, any> = {};
export function renderStems() {
  const st = S.stems;
  STEMS.NAMES.forEach((n) => {
    const d = stripEls[n];
    d.querySelector('.m').classList.toggle('on', !!st.mute[n]);
    d.querySelector('.s').classList.toggle('on', !!st.solo[n]);
    d.classList.toggle('empty', !st.result);
    d.classList.toggle('silent', !!st.result && stemGain(n) === 0);
    const vol = d.querySelector('.svol2') as HTMLInputElement;
    if (vol && shadow.activeElement !== vol) vol.value = String(st.vol[n] ?? 1);
    const cv = d.querySelector('.swave');
    if (!cv.clientWidth || !cv.clientHeight) return;
    const dpr = window.devicePixelRatio || 1;
    const w = Math.round(cv.clientWidth * dpr), h = Math.round(cv.clientHeight * dpr);
    const resized = cv.width !== w || cv.height !== h;
    if (resized) { cv.width = w; cv.height = h; }
    const sig = `${w}|${h}|${!!st.result}`;
    if (!resized && drawnWave[n] === sig && drawnFor[n] === st.result) return;
    drawnWave[n] = sig;
    drawnFor[n] = st.result;
    const g = cv.getContext('2d');
    g.clearRect(0, 0, w, h);
    g.fillStyle = '#1e2b0b';
    if (st.result) {
      if (!peakCache || peakCache.forResult !== st.result || peakCache.w !== w) {
        const data: Record<string, Float32Array> = {};
        STEMS.NAMES.forEach((k) => { data[k] = DSP.peaks(st.result[k], w); });
        peakCache = { forResult: st.result, w, data };
      }
      const pk = peakCache.data[n];
      for (let x = 0; x < w; x++) {
        const a = Math.max(-1, pk[x * 2]), b = Math.min(1, pk[x * 2 + 1]);
        g.fillRect(x, h / 2 - b * h * 0.48, 1, Math.max(1, (b - a) * h * 0.48));
      }
    } else g.fillRect(0, h / 2, w, 1);
  });
  $('.split').textContent = st.busy ? 'SPLITTING…' : 'SPLIT SELECTION';
  $('.split').disabled = st.busy;
  if (st.busy) $('.ai-split').disabled = true; else renderAI();
  // stems stay after the sample changes (USE AS SAMPLE, UNDO), so say which sample they came from
  $('.stem-of').textContent = st.result ? `${st.result.ai ? 'AI ' : ''}STEMS OF: ${String(st.name).toUpperCase().slice(0, 40)}` : `UP TO ${MAX_STEM_SECONDS} S · RUNS ON YOUR COMPUTER`;
  $('.stem-play').textContent = st.preview ? '■ STOP' : '▶ PREVIEW';
  renderStemDragChips();
}

export function initUiStems() {
  STEMS.NAMES.forEach((n) => {
    const d = document.createElement('div');
    d.className = 'strip';
    d.innerHTML = `<span class="lcdbox sname">${n.toUpperCase()}</span><canvas class="swave" aria-hidden="true"></canvas>
      <button class="k xs m" title="Mute">${LED}M</button><button class="k xs s" title="Solo">${LED}S</button>
      <input type="range" class="svol2" min="0" max="1.5" step="0.01" value="1" aria-label="${n} volume">`;
    d.querySelector('.m').addEventListener('click', () => { S.stems.mute[n] = !S.stems.mute[n]; updateStemGains(); renderStems(); });
    d.querySelector('.s').addEventListener('click', () => { S.stems.solo[n] = !S.stems.solo[n]; updateStemGains(); renderStems(); });
    d.querySelector('.svol2').addEventListener('input', (e) => {
      S.stems.vol[n] = +(e.target as HTMLInputElement).value;
      updateStemGains();
      d.classList.toggle('silent', !!S.stems.result && stemGain(n) === 0);
    });
    stripEls[n] = d;
    $('.strips').appendChild(d);
  });
}
