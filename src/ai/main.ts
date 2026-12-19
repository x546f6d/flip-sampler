// FLIP AI stem split. Runs in a hidden extension page (ai.html) inside the panel, so the heavy parts
// (onnxruntime, the 170 MB model) live in the extension's own storage and security policy, not YouTube's.
// The model is Meta's HTDemucs (4 stems), as packaged by demucs-js on npm. It is downloaded once, on the
// user's click, checked against npm's published SHA-512, unpacked and kept in this page's IndexedDB.
// Talks to the panel through a MessagePort handed over in the first message.
import * as ort from 'onnxruntime-web'; // the default build: WebGPU (JSEP) and plain WebAssembly from one runtime
import { separateTracks } from './demucs/apply';

const MODEL_URL = 'https://registry.npmjs.org/demucs/-/demucs-1.0.0.tgz';
const MODEL_SHA512 = 'c6D0GHEnQz/1zdRQNLy1uCZdCByPnKHcYOs4a3VuMgrYNF7V2PgNQ1fQavue1DE40ow3xD7RWz92RxdWQNFTMw==';
const MODEL_FILE = 'package/htdemucs.onnx';
const MODEL_KEY = 'htdemucs@demucs-1.0.0';
const SR = 44100; // the model's rate
const SEGMENT = 7.8; // seconds per model run

ort.env.wasm.wasmPaths = chrome.runtime.getURL('ort/');
ort.env.wasm.numThreads = 1; // threads need cross-origin isolation, which a page inside YouTube can't have
ort.env.wasm.proxy = false;
ort.env.logLevel = 'error'; // onnxruntime's own warnings (e.g. about the CPU) aren't problems

// ---------------- storage (this extension page's own IndexedDB)
let dbp: Promise<IDBDatabase> | null = null;
const db = () => {
  if (!dbp) {
    dbp = new Promise<IDBDatabase>((res, rej) => {
      const r = indexedDB.open('flip-ai', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('models');
      r.onsuccess = () => {
        r.result.onversionchange = () => { r.result.close(); dbp = null; };
        r.result.onclose = () => { dbp = null; };
        res(r.result);
      };
      r.onerror = () => { dbp = null; rej(r.error); };
      r.onblocked = () => { dbp = null; rej(new Error('AI storage blocked by another tab')); };
    });
  }
  return dbp;
};
async function idb<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest): Promise<T> {
  const d = await db();
  return new Promise((res, rej) => {
    const tx = d.transaction('models', mode);
    const q = fn(tx.objectStore('models'));
    let out: T;
    q.onsuccess = () => {
      out = q.result as T;
      if (mode !== 'readwrite') res(out);
    };
    q.onerror = () => rej(q.error);
    if (mode === 'readwrite') {
      tx.oncomplete = () => res(out);
      tx.onerror = () => rej(tx.error);
      tx.onabort = () => rej(tx.error || new Error('IndexedDB transaction aborted'));
    }
  });
}
const getModel = () => idb<ArrayBuffer | undefined>('readonly', (s) => s.get(MODEL_KEY));
const hasModel = async () => (await idb<number>('readonly', (s) => s.count(MODEL_KEY))) > 0;

// ---------------- download: .tgz from npm -> check -> gunzip -> pull the .onnx out of the tar
async function download(progress: (done: number, total: number) => void) {
  const res = await fetch(MODEL_URL, { cache: 'no-store' });
  if (!res.ok || !res.body) throw new Error(`download failed (${res.status})`);
  const total = +res.headers.get('content-length') || 98e6;
  const reader = res.body.getReader();
  const parts: Uint8Array[] = [];
  let got = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value); got += value.length;
    progress(got, total);
  }
  let tgz: Uint8Array<ArrayBuffer> | null = new Uint8Array(got);
  let o = 0;
  for (const p of parts) { tgz.set(p, o); o += p.length; }
  parts.length = 0;
  const hash = btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.digest('SHA-512', tgz))));
  if (hash !== MODEL_SHA512) throw new Error('the downloaded file isn’t the expected one (checksum mismatch)');
  const blob = new Blob([tgz]);
  tgz = null;
  let tar: Uint8Array | null = new Uint8Array(await new Response(blob.stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
  const onnx = untar(tar, MODEL_FILE);
  if (!onnx) throw new Error('model file not found in the package');
  const buf = onnx.slice().buffer;
  tar = null;
  await idb('readwrite', (s) => s.put(buf, MODEL_KEY));
}
function untar(tar: Uint8Array, want: string): Uint8Array | null {
  const dec = new TextDecoder();
  for (let o = 0; o + 512 <= tar.length;) {
    const name = dec.decode(tar.subarray(o, o + 100)).replace(/\0.*$/s, '');
    if (!name) break;
    const size = parseInt(dec.decode(tar.subarray(o + 124, o + 136)).replace(/\0.*$/s, '').trim() || '0', 8);
    const prefix = dec.decode(tar.subarray(o + 345, o + 500)).replace(/\0.*$/s, '');
    const full = prefix ? `${prefix}/${name}` : name;
    if (full === want) return tar.subarray(o + 512, o + 512 + size);
    o += 512 + Math.ceil(size / 512) * 512;
  }
  return null;
}

// ---------------- the model
let session: Promise<any> | null = null;
let ortSession: ort.InferenceSession | null = null;
let backend = '';
async function gpuOK() {
  try { const nav = navigator as any; return !!(nav.gpu && (await nav.gpu.requestAdapter())); } catch (e) { return false; }
}
function model() {
  if (!session) session = (async () => {
    const weights = await getModel();
    if (!weights) throw new Error('model not downloaded');
    const bytes = new Uint8Array(weights);
    let s: ort.InferenceSession;
    if (await gpuOK()) {
      try {
        s = await ort.InferenceSession.create(bytes, { executionProviders: ['webgpu'] });
        backend = 'webgpu';
      } catch (e) {
        s = await ort.InferenceSession.create(bytes, { executionProviders: ['wasm'] });
        backend = 'wasm';
      }
    } else {
      s = await ort.InferenceSession.create(bytes, { executionProviders: ['wasm'] });
      backend = 'wasm';
    }
    ortSession = s;
    return {
      sources: ['drums', 'bass', 'other', 'vocals'], audioChannels: 2, samplerate: SR, segment: SEGMENT,
      validLength(len: number) { const t = Math.floor(SEGMENT * SR); if (t < len) throw new Error('chunk too long'); return t; },
      async forward(mix, magspec) {
        const feeds = {
          [s.inputNames[0]]: new ort.Tensor('float32', mix.data, mix.shape),
          [s.inputNames[1]]: new ort.Tensor('float32', magspec.data, magspec.shape),
        };
        const r = await s.run(feeds);
        const a = r[s.outputNames[0]], b = r[s.outputNames[1]];
        return { outX: { data: a.data, shape: a.dims }, outXt: { data: b.data, shape: b.dims } };
      },
    };
  })().catch((e) => { session = null; throw e; });
  return session;
}

// linear resampling between the sample's rate and the model's
function resample(ch: Float32Array[], from: number, to: number, len?: number) {
  if (from === to) return ch;
  const n = len || Math.round((ch[0].length * to) / from);
  return ch.map((d) => {
    const o = new Float32Array(n), r = from / to;
    for (let i = 0; i < n; i++) { const p = i * r, i0 = p | 0, f = p - i0; o[i] = (d[i0] || 0) + ((d[i0 + 1] ?? d[i0] ?? 0) - (d[i0] || 0)) * f; }
    return o;
  });
}

// ---------------- messages from the panel
let port: MessagePort | null = null;
window.addEventListener('message', (e) => {
  // the panel hands over a private channel once; everything after goes through it
  if (port || !e.data || e.data.type !== 'flip-ai-hello' || !e.ports[0]) return;
  port = e.ports[0];
  port.onmessage = (m) => handle(m.data);
  port.postMessage({ type: 'ready' });
});
try { window.parent.postMessage({ type: 'flip-ai-up' }, '*'); } catch (e) { /* noop */ }

async function handle(msg) {
  const reply = (data, transfer: Transferable[] = []) => port.postMessage({ id: msg.id, ...data }, transfer);
  const progress = (stage: string, done: number, total: number) => port.postMessage({ id: msg.id, type: 'progress', stage, done, total });
  try {
    if (msg.type === 'status') return reply({ type: 'status', model: await hasModel(), gpu: await gpuOK() });
    if (msg.type === 'download') {
      await download((d, t) => progress('download', d, t));
      return reply({ type: 'done' });
    }
    if (msg.type === 'forget') {
      const s = ortSession;
      ortSession = null;
      session = null;
      if (s) { try { await s.release(); } catch (e) { /* noop */ } }
      await idb('readwrite', (st) => st.delete(MODEL_KEY));
      return reply({ type: 'done' });
    }
    if (msg.type === 'split') {
      const { ch, sr } = msg as { ch: Float32Array[]; sr: number };
      progress('load', 0, 1);
      const m = await model();
      const len = ch[0].length;
      const input = resample(ch.length > 1 ? ch : [ch[0], ch[0]], sr, SR);
      const tracks = await separateTracks(m, { channelData: input, sampleRate: SR }, (d, t) => progress('split', d, t));
      const out: Record<string, Float32Array[]> = {};
      for (const [name, t] of Object.entries(tracks) as [string, { channelData: Float32Array[] }][]) {
        if (name === 'other') continue; // panel computes music = mix - drums - bass - vocals
        out[name] = sr === SR ? t.channelData.map((c) => c.slice()) : resample(t.channelData, SR, sr, len);
      }
      const transfer = Object.values(out).flat().map((a) => a.buffer);
      return reply({ type: 'result', stems: out, backend }, transfer);
    }
    reply({ type: 'error', message: 'unknown request' });
  } catch (e) {
    reply({ type: 'error', message: e && e.message ? e.message : String(e) });
  }
}
