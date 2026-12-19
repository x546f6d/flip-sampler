import type { Target } from './types';
import type { ExportFormat } from '../lib/formats';
import { DR, FX, NPADS, PAD_DEF, PATS, clone, makePattern } from './config';

// ================================================================ state
export const S = {
  ctx: null, mix: null, live: { v: { choke: {} } } as Target,
  video: null, capStream: null, capNode: null, capTrack: null,
  ring: null, ringPos: 0, ringFilled: 0, listening: false,
  recording: false, recChunks: [], recLen: 0, recName: '',
  src: null, srcVer: 0, sr: 48000, name: '', sel: [0, 1], markers: [],
  pitch: 0, speed: 100, link: true, reverse: false, filter: 100, rate: 100, bits: 16, hq: false, formant: false, formantShift: 0,
  procBuf: null, procRev: null, procVer: 0, busy: false,
  undo: [], redo: [], recent: [], editVer: 0, lane: 'vel', laneTrack: 'kick', grooveOn: false, groove: null as number[] | null,
  preview: null, loopPreview: true, playhead: null,
  kitId: 'boombap', kitBuffers: [], kitVer: 0, labels: DR.KITS.boombap.labels.slice(),
  patterns: Object.fromEntries(PATS.map((p) => [p, makePattern()])), cur: 'A', playLetter: 'A', queued: null, patStart: 0, gridPage: 0,
  song: { on: false, chain: ['A'] },
  padParams: Array.from({ length: NPADS }, () => ({ ...PAD_DEF })), editPad: 0,
  bank: 'A', levels: { on: false, param: 'tune' }, nr: { on: false, rate: 3 }, fullLevel: false,
  nv: { param: 'off', val: 0 }, erasing: false, countIn: false, marks: [] as { t: number; label: string }[],
  rec: { armed: false, q: 3, take: 0 }, held: new Map(), click: false, clickRate: 4, taps: [],
  padRec: {
    recording: false,
    chunks: [] as [Float32Array, Float32Array][],
    len: 0,
    buf: null as AudioBuffer | null,
    ch: null as Float32Array[] | null,
    ver: 0,
    preview: null as AudioBufferSourceNode | null,
    node: null as AudioNode | null,
    clkTimer: 0,
    clkNext: 0,
    clkStep: 0,
  },
  bpm: 90, swing: 58, humanize: 3, playing: false, freeRun: false, timer: null, nextTime: 0, pos: 0, anchor: { time: 0, pos: 0 },
  loopSample: false, loopBars: 2, drumVol: 0.9, sampleVol: 0.9, keysVol: 0.8, clickVol: 1.0,
  exportBars: 4, exportFormat: 'wav16' as ExportFormat,
  fx: clone(FX.DEFAULTS),
  keys: {
    style: 'auto', source: 'sample', bars: 4, keyOverride: 'auto', tune: 0,
    layers: { chords: true, melody: true, bass: false }, sounds: { chords: 'auto', melody: 'auto' },
    seed: 1, result: null, analysis: null, analysisFor: null, savedKey: null,
  },
  stems: { result: null, bufs: null, mute: {}, solo: {}, vol: { drums: 1, bass: 1, vocals: 1, music: 1 }, busy: false, preview: null, name: '' },
  projName: 'UNTITLED', audioLoaded: false, savedAudioVer: -1,
  view: 'pill', tab: 'sample', pos2: null, active: false, pro: false, wide: false, recorder: null, recorderType: '',
  wview: [0, 1], snap: true, mute: {}, solo: {}, perfFilter: 0, perf: null,
  midi: { direct: false, bridge: false, blocked: false, inputs: [], padNotes: Array.from({ length: 16 }, (_, i) => 36 + i), vel: 'on', mode: 'pads', pitchBend: 0, map: {}, clock: 'int', last: '', auto: false },
  learn: null, padLearn: -1, clockTicks: [],
  // caches and bookkeeping filled in as FLIP runs
  peaks: null, peaksFor: null, peaksKey: '', peakMax: 1, peakMaxFor: null, ovPeaks: null, ovFor: null,
  capMute: null, deadChecks: 0, patternEdited: false, stutKey: null, savedKitVer: -1,
};
export const curPat = () => S.patterns[S.cur];
export const LEARN = new Map(); // MIDI-learnable controls: id -> { label, kind, apply }
