
// Shared constants and small helpers. The DSP / drum / FX / keys / stems / storage libraries are re-exported
// under their short names so every module uses them the same way.
import DSP from '../lib/dsp';
import DR from '../lib/drums';
import FX from '../lib/fx';
import KEYS from '../lib/keys';
import STEMS from '../lib/stems';
import DISK from '../lib/disk';
import PERF from '../lib/perf';
import FORMATS from '../lib/formats';

export { DSP, DR, FX, KEYS, STEMS, DISK, PERF, FORMATS };
export const ROWS = DR.ROWS;
export const RING_SECONDS = 15;
export const MAX_REC_SECONDS = 180;
export const MAX_STEM_SECONDS = 20;
export const NPADS = 16;
export const UNDO_BYTES = 256e6; // undo keeps at most ~256 MB of audio
export const RECENT_BYTES = 192e6; // recent samples list keeps at most ~192 MB
// capture worklet location: the extension's file, or next to this script on the test page
export const WORKLET_URL = (() => {
  try { if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.getURL) return chrome.runtime.getURL('capture-worklet.js'); } catch (e) { /* not an extension */ }
  const cs = document.currentScript as HTMLScriptElement;
  return cs && cs.src ? new URL('capture-worklet.js', cs.src).href : null;
})();
export const audioBytes = (list) => {
  const seen = new Set();
  let b = 0;
  list.forEach((x) => { if (x && x.src && !seen.has(x.src)) { seen.add(x.src); b += x.src.reduce((a, c) => a + c.byteLength, 0); } });
  return b;
};
export const MAXSTEPS = 128; // 8 bars of 16ths per pattern
export const PATS = ['A', 'B', 'C', 'D'];
export const KEYROWS = ['zxcv', 'asdf', 'qwer', '1234']; // pad 1 = bottom-left, like the hardware
export const padKey = (i) => KEYROWS[Math.floor(i / 4)][i % 4];
export const Q_OPTS: [string, number][] = [['OFF', 0], ['1/8', 2], ['1/8T', 4 / 3], ['1/16', 1], ['1/16T', 2 / 3], ['1/32', 0.5]];
export const NR_OPTS: [string, number][] = [['1/4', 4], ['1/8', 2], ['1/8T', 4 / 3], ['1/16', 1], ['1/16T', 2 / 3], ['1/32', 0.5]];
export const SWING_CYCLE: (number | null)[] = [null, 50, 54, 58, 62, 66, 70, 75];
export const PAD_DEF = { tune: 0, vol: 100, pan: 0, attack: 0, decay: 100, release: 15, cutoff: 100, reso: 0, fenv: 0, lfoRate: 35, lfoAmt: 0, mode: 'oneshot', choke: 1, reverse: false, fadeOut: 0, loopXfade: 0, layer: 0 };
export const TRACKS = [...ROWS, 'chops', 'loop', 'keys']; // mute / solo targets
export const fadeSec = (v) => Math.pow(v / 100, 2) * 0.5;
export const xfadeSec = (v) => (v / 100) * 0.1; // 0..100 ms loop crossfade

export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
export const clone = (o) => JSON.parse(JSON.stringify(o));
export const fmt = (s) => {
  s = Math.max(0, s);
  const m = Math.floor(s / 60);
  const r = s - m * 60;
  return m ? `${m}:${r.toFixed(1).padStart(4, '0')}` : `${r.toFixed(2)}s`;
};
export const fmtClock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
export const slug = (s) => (s || 'sample').replace(/[^\p{L}\p{N}]+/gu, '_').replace(/^_+|_+$/g, '').slice(0, 40) || 'sample';
export const hash01 = (n) => { n = Math.imul((n | 0) ^ 0x9e3779b9, 0x85ebca6b); n ^= n >>> 13; n = Math.imul(n, 0xc2b2ae35); n ^= n >>> 16; return (n >>> 0) / 4294967296; };
export const rateHz = (v) => (v >= 100 ? 0 : Math.round(4000 * Math.pow(11, v / 99)));
const rateVal = (hz) => Math.round((99 * Math.log(hz / 4000)) / Math.log(11));
export const VINTAGE: [string, number, number][] = [['OFF', 100, 16], ['40K 12-BIT', rateVal(40000), 12], ['26K 12-BIT', rateVal(26040), 12], ['16K 8-BIT', rateVal(16000), 8]];
// pad parameter curves
export const attackSec = (v) => Math.pow(v / 100, 2) * 1.0;
export const decaySec = (v) => 0.02 + Math.pow(v / 100, 2) * 3;
export const releaseSec = (v) => 0.005 + Math.pow(v / 100, 2) * 2;
export const cutoffHz = (v) => (v >= 100 ? 20000 : 80 * Math.pow(250, v / 100));
export const lfoHz = (v) => 0.1 * Math.pow(120, v / 100);
export const makePattern = () => {
  const rows = {};
  ROWS.forEach((r) => (rows[r] = new Array(MAXSTEPS).fill(0)));
  return { bars: 1, rows, chops: new Array(MAXSTEPS).fill(0), events: [], swing: {}, lanes: {} };
};
export const prefs = {
  get: (): Promise<any> => new Promise((res) => { try { chrome.storage.local.get('cratePrefs', (v) => res((v && v.cratePrefs) || {})); } catch (e) { res({}); } }),
  set: (o) => { try { chrome.storage.local.set({ cratePrefs: o }); } catch (e) { /* extension reloaded */ } },
};
