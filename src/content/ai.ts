// The panel's side of the AI stem split: a hidden extension page (ai.html) does the work; this file opens
// it, talks to it over a private MessageChannel, and turns its answer into FLIP's four stems.
import { DSP, STEMS } from './config';
import { S } from './state';
import { resumeAudio } from './engine';
import { stopStemPreview } from './stems';
import { shadow, $ } from './ui/panel';
import { renderStems } from './ui/stems';
import { lcdMsg, toast } from './ui/updaters';

export const AI_MAX_SECONDS = 60;
const extOK = () => { try { return typeof chrome !== 'undefined' && !!chrome.runtime && !!chrome.runtime.getURL; } catch (e) { return false; } };

let port: MessagePort | null = null;
let ready: Promise<void> | null = null;
let nextId = 1;
const pending = new Map<number, { res: (v) => void; rej: (e: Error) => void; progress?: (m) => void }>();

function connect(): Promise<void> {
  if (ready) return ready;
  ready = new Promise<void>((res, rej) => {
    const url = chrome.runtime.getURL('ai.html');
    const origin = new URL(url).origin;
    const frame = document.createElement('iframe');
    frame.className = 'ai-frame';
    frame.src = url;
    frame.setAttribute('aria-hidden', 'true');
    frame.tabIndex = -1;
    frame.style.cssText = 'position:absolute;width:1px;height:1px;border:0;opacity:0;pointer-events:none';
    shadow.appendChild(frame);
    let tries = 0, timer = 0, done = false;
    const cleanup = () => {
      clearInterval(timer);
      frame.removeEventListener('load', sendHello);
      window.removeEventListener('message', onUp);
    };
    const sendHello = () => {
      if (done) return;
      if (++tries > 40) { done = true; cleanup(); ready = null; frame.remove(); rej(new Error('the AI helper didn’t start')); return; }
      if (!frame.contentWindow) return;
      const ch = new MessageChannel();
      ch.port1.onmessage = (e) => {
        const m = e.data;
        if (m.type === 'ready') {
          if (done) return;
          done = true;
          cleanup();
          port = ch.port1;
          res();
          return;
        }
        const p = pending.get(m.id);
        if (!p) return;
        if (m.type === 'progress') { p.progress && p.progress(m); return; }
        pending.delete(m.id);
        if (m.type === 'error') p.rej(new Error(m.message)); else p.res(m);
      };
      try { frame.contentWindow.postMessage({ type: 'flip-ai-hello' }, origin, [ch.port2]); } catch (e) { /* not loaded yet */ }
    };
    const onUp = (e: MessageEvent) => {
      if (e.source === frame.contentWindow && e.data && e.data.type === 'flip-ai-up') sendHello();
    };
    window.addEventListener('message', onUp);
    frame.addEventListener('load', sendHello);
    timer = window.setInterval(sendHello, 400);
  });
  return ready;
}
async function ask(msg, progress?: (m) => void, transfer: Transferable[] = []): Promise<any> {
  await connect();
  const id = nextId++;
  return new Promise((res, rej) => {
    pending.set(id, { res, rej, progress });
    port.postMessage({ ...msg, id }, transfer);
  });
}

const bar = (f: number) => { const n = Math.round(Math.max(0, Math.min(1, f)) * 12); return `${'█'.repeat(n)}${'░'.repeat(12 - n)}`; };
let aiState = { model: false, gpu: false, checked: false };

export async function aiStatus() {
  if (!extOK()) return aiState;
  try { const s = await ask({ type: 'status' }); aiState = { model: s.model, gpu: s.gpu, checked: true }; } catch (e) { /* helper missing */ }
  renderAI();
  return aiState;
}
export function renderAI() {
  const st = $('.ai-status');
  if (!st) return;
  const box = $('.ai-consent');
  if (!extOK()) { st.textContent = 'AI SPLIT WORKS IN THE INSTALLED EXTENSION'; $('.ai-split').disabled = true; return; }
  $('.ai-split').disabled = S.stems.busy;
  st.textContent = !aiState.checked ? '' : aiState.model ? `AI MODEL READY · RUNS ON ${aiState.gpu ? 'YOUR GRAPHICS CARD' : 'THE CPU (SLOW)'}` : 'AI MODEL NOT DOWNLOADED YET';
  $('.ai-forget').hidden = !aiState.model;
  if (aiState.model) box.hidden = true;
}

async function downloadModel() {
  if (S.stems.busy) return false;
  S.stems.busy = true;
  renderStems();
  $('.ai-consent').hidden = true;
  lcdMsg('GETTING THE AI MODEL…', true);
  try {
    await ask({ type: 'download' }, (m) => lcdMsg(`DOWNLOADING AI MODEL ${bar(m.done / m.total)} ${Math.round((m.done / m.total) * 100)}%`, true));
    aiState.model = true;
    toast('AI model downloaded and kept in your browser. Splitting…');
    renderAI();
    return true;
  } catch (e) {
    toast('AI model download failed: ' + e.message);
    renderAI();
    return false;
  } finally {
    S.stems.busy = false;
    renderStems();
  }
}

/** split the selection with the AI model (asks before the one-time download) */
export async function aiSplit() {
  if (S.stems.busy) return;
  if (!S.src) return toast('Sample something first.');
  if (!extOK()) return toast('AI SPLIT works in the installed extension.');
  stopStemPreview();
  S.stems.busy = true;
  renderStems();
  try {
    await resumeAudio();
    if (!aiState.checked) await aiStatus();
    if (!aiState.checked) { toast('The AI helper didn’t start. Reload the page and try again.'); return; }
    if (!S.src) { toast('Sample something first.'); return; }
    const len = S.src[0].length;
    const a = Math.floor(S.sel[0] * len), b = Math.floor(S.sel[1] * len);
    if ((b - a) / S.sr > AI_MAX_SECONDS) { toast(`Select ${AI_MAX_SECONDS} s or less for AI SPLIT (drag a part, then CROP).`); return; }
    if (!aiState.model) { $('.ai-consent').hidden = false; lcdMsg('AI SPLIT NEEDS A ONE-TIME DOWNLOAD: SEE BELOW.'); return; }
    const srcName = S.name;
    const mix = DSP.slice(S.src, a, b);
    const send = mix.map((c) => c.slice());
    const t0 = performance.now();
    const r = await ask({ type: 'split', ch: send, sr: S.sr }, (m) => {
      if (m.stage === 'load') lcdMsg('AI SPLIT: LOADING THE MODEL…', true);
      else lcdMsg(`AI SPLIT ${bar(m.done / m.total)} ${m.done}/${m.total}`, true);
    }, send.map((c) => c.buffer));
    const st = r.stems;
    // whatever the model leaves out goes to MUSIC, so the four stems still add up to the original
    const music = mix.map((m, c) => {
      const o = new Float32Array(m.length);
      for (let i = 0; i < o.length; i++) o[i] = m[i] - st.drums[c][i] - st.bass[c][i] - st.vocals[c][i];
      return o;
    });
    const res = { drums: st.drums, bass: st.bass, vocals: st.vocals, music, mono: false, ai: true };
    S.stems.result = res;
    S.stems.name = srcName;
    S.stems.bufs = {};
    STEMS.NAMES.forEach((n) => (S.stems.bufs[n] = DSP.makeBuffer(S.ctx, res[n], S.sr)));
    S.stems.mute = {}; S.stems.solo = {};
    toast(`AI split done in ${Math.round((performance.now() - t0) / 1000)} s (${r.backend === 'webgpu' ? 'graphics card' : 'CPU'}). Mute or solo, then USE AS SAMPLE.`);
  } catch (e) {
    console.error('[FLIP]', e);
    toast('AI split failed: ' + e.message + '. The quick SPLIT still works.');
  } finally {
    S.stems.busy = false;
    renderStems();
  }
}

export function initAI() {
  $('.ai-split').addEventListener('click', aiSplit);
  $('.ai-get').addEventListener('click', async () => { if (await downloadModel()) aiSplit(); });
  $('.ai-no').addEventListener('click', () => { $('.ai-consent').hidden = true; });
  const forget = $('.ai-forget');
  forget.addEventListener('click', async () => {
    if (S.stems.busy) return toast('Wait for the AI split to finish.');
    if (!forget.dataset.sure) { forget.dataset.sure = '1'; forget.textContent = 'SURE?'; setTimeout(() => { delete forget.dataset.sure; forget.textContent = 'REMOVE MODEL'; }, 2500); return; }
    S.stems.busy = true;
    renderStems();
    try {
      await ask({ type: 'forget' });
      aiState.model = false;
      toast('AI model removed from your browser.');
      renderAI();
    } catch (e) {
      toast('Could not remove AI model: ' + e.message);
    } finally {
      S.stems.busy = false;
      renderStems();
    }
  });
  renderAI();
}
