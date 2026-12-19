import type { StepOpts, Target } from './types';
import { DR, DSP, FORMATS, FX, KEYS, ROWS, STEMS, clamp, releaseSec, slug } from './config';
import { S, curPat } from './state';
import { buildMix, resumeAudio, target } from './engine';
import { loadSample, snapshot } from './capture';
import { padRegion, playBuf, playPad } from './voices';
import { ALL, eventsAt, locate, patSteps, scheduleStep, songOn, stepDur, stepHits, stopBeat, swingOffset } from './sequencer';
import { currentKey } from './keys';
import { lcdMsg, syncBeatControls, toast } from './ui/updaters';

// ================================================================ rendering / export
export function download(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.style.display = 'none';
  document.documentElement.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 15000);
}
export const wavBytes = (ch) => DSP.encodeWav(ch, S.sr);
const encode = (ch, sr = S.sr) => FORMATS.encodeAudio(ch, sr, S.exportFormat);
const encodeBlob = async (ch, sr = S.sr) => { const r = await encode(ch, sr); return { blob: new Blob([r.data as BlobPart], { type: r.mime }), ext: r.ext, mime: r.mime, data: r.data }; };
const tag = () => slug(S.name);
const settingsTag = () => (S.pitch ? `_${S.pitch > 0 ? '+' : ''}${S.pitch}st` : '') + (S.speed !== 100 ? `_${S.speed}pct` : '');
const exportSteps = () => (songOn() ? S.song.chain.reduce((a, l) => a + patSteps(S.patterns[l]), 0) : Math.max(patSteps(curPat()), S.exportBars * 16));
const lengthLabel = () => (songOn() ? 'song' : `${exportSteps() / 16}bars`);

async function renderBeat(steps, opts, { fold = true, noise = true } = {}) {
  await resumeAudio();
  if (!S.kitBuffers.length) S.kitBuffers = await DR.loadKit(S.ctx, S.kitId === 'custom' ? 'boombap' : S.kitId);
  const sr = S.sr;
  const loopLen = steps * stepDur();
  const tail = 2.5 + FX.tailSeconds(S.fx, S.bpm);
  const oc = new OfflineAudioContext(2, Math.ceil((loopLen + tail) * sr), sr);
  const mix = buildMix(oc, true, noise, fold ? loopLen : undefined);
  const tgt = target(oc, mix);
  for (let g = 0; g < steps; g++) scheduleStep(tgt, g, g * stepDur() + 0.0005, opts);
  if (fold && tgt.v.loop) { try { tgt.v.loop.stop(loopLen + 0.0005); } catch (e) { /* noop */ } }
  const buf = await oc.startRendering();
  const n = Math.round(loopLen * sr);
  return DSP.getChannels(buf).map((d) => {
    const o = new Float32Array(fold ? n : d.length);
    if (fold) for (let i = 0; i < d.length; i++) o[i % n] += d[i]; // fold the tail back in: seamless loop
    else o.set(d);
    for (let i = 0; i < o.length; i++) o[i] = clamp(o[i], -1, 1);
    return o;
  });
}
async function renderSampleFx() {
  const buf = S.procBuf;
  if (!S.fx.route.sample || !FX.anyOn(S.fx)) return DSP.getChannels(buf);
  const oc = new OfflineAudioContext(2, Math.ceil((buf.duration + FX.tailSeconds(S.fx, S.bpm)) * S.sr), S.sr);
  const mix = buildMix(oc, true);
  mix.buses.sample.g.gain.value = 1;
  playBuf(oc, buf, mix.sampleBus, 0);
  const out = await oc.startRendering();
  return DSP.getChannels(out).map((d) => d.map((v) => clamp(v, -1, 1)));
}
// one pad, exactly as it sounds (tune / filter / envelope), no FX
export async function renderPad(i: number): Promise<Float32Array[]> {
  const P = S.padParams[i];
  const reg = padRegion(i);
  if (!S.procBuf || !reg) throw new Error('Pad has no chop.');
  const natural = ((reg[1] - reg[0]) * S.procBuf.duration) / Math.pow(2, P.tune / 12);
  const oc = new OfflineAudioContext(2, Math.ceil((natural + releaseSec(P.release) * 2 + 0.1) * S.sr), S.sr);
  const tgt: Target = { ctx: oc, drumBus: oc.destination, sampleBus: oc.destination, v: { choke: {} } };
  playPad(tgt, i, 0, { vel: 1, len: P.mode === 'loop' ? natural : null });
  const ch = DSP.getChannels(await oc.startRendering());
  return DSP.trimSilence(ch, S.sr, 0.0005) || ch;
}
const isSilent = (ch) => ch.every((d) => { for (let i = 0; i < d.length; i += 31) if (Math.abs(d[i]) > 0.0008) return false; return true; });
const gmNotes = () => {
  const pool = [37, 39, 56, 70, 75, 76, 54, 60];
  const used = new Set<number>();
  return ROWS.map((_, ri) => {
    const l = (S.labels[ri] || '').toLowerCase();
    let n = ri === 0 ? 36 : ri === 2 ? 42 : ri === 3 ? 46
      : /clap|snap/.test(l) ? 39 : /rim|stick/.test(l) ? 37 : /shak|mara/.test(l) ? 70
      : ri === 1 ? 38 : ri === 4 ? 39 : 75;
    if (used.has(n)) n = pool.find((p) => !used.has(p)) ?? n;
    used.add(n);
    return n;
  });
};
const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const noteName = (n) => `${NOTE_NAMES[n % 12].replace('#', 's')}${Math.floor(n / 12) - 2}`;
function midiPack() {
  const steps = exportSteps();
  const spb = 60 / S.bpm;
  const gm = gmNotes();
  const drums = [], chops = [];
  for (let g = 0; g < steps; g++) {
    const L = locate(g, false);
    const pat = L.pat, local = L.local;
    const sw = (key, posF) => swingOffset(pat, key, posF);
    ROWS.forEach((r, ri) => {
      const v = pat.rows[r][local];
      const hits = v ? stepHits(pat, r, ri, local, g, v === 2 ? 1 : 0.45) : null;
      if (hits) hits.forEach(([dt, vel]) => drums.push({ t: Math.max(0, g + sw(r, local) + dt) / 4, d: 0.25 / hits.length, n: gm[ri], v: Math.min(1, vel) }));
    });
    const c = pat.chops[local];
    const chopLen = (i) => { const reg = padRegion(i); return reg && S.procBuf ? Math.min(8, ((reg[1] - reg[0]) * S.procBuf.duration) / Math.pow(2, S.padParams[i].tune / 12) / spb) : 0.5; };
    const ch = c && padRegion(c - 1) ? stepHits(pat, 'chops', ROWS.length, local, g, 1) : null;
    if (ch) ch.forEach(([dt, vel]) => chops.push({ t: Math.max(0, g + sw('chops', local) + dt) / 4, d: ch.length > 1 ? 0.25 / ch.length : chopLen(c - 1), n: 36 + c - 1, v: Math.min(1, vel) }));
    eventsAt(pat, local).forEach((e) => {
      const t = (g - local + e.t + sw(e.k === 'drum' ? ROWS[e.i] : 'chops', e.t)) / 4;
      if (e.k === 'drum') drums.push({ t, d: 0.25, n: gm[e.i], v: e.v });
      else chops.push({ t, d: e.len != null ? e.len / 4 : chopLen(e.i), n: 36 + e.i, v: e.v });
    });
  }
  return DSP.makeMidi(S.bpm, [{ name: 'Chops', ch: 0, notes: chops }, { name: 'Drums', ch: 9, notes: drums }], steps / 4);
}

/** one file for dragging into a DAW: the sample, a pad, a stem, the beat, the drums, or the keys (audio or MIDI) */
export async function renderFile(kind: string, i = 0): Promise<{ data: BlobPart; name: string; type: string } | null> {
  const audio = async (ch, name, sr = S.sr) => { const r = await encode(ch, sr); return { data: r.data, name: `${name}.${r.ext}`, type: r.mime }; };
  const bpm = Math.round(S.bpm);
  if (kind === 'sample') return S.procBuf ? audio(await renderSampleFx(), `${tag()}${settingsTag()}`) : null;
  if (kind === 'pad') return S.procBuf && padRegion(i) ? audio(await renderPad(i), `${tag()}_chop${String(i + 1).padStart(2, '0')}`) : null;
  if (kind === 'stem') {
    const nm = STEMS.NAMES[i];
    return S.stems.result && nm && S.stems.result[nm] ? audio(S.stems.result[nm], `${slug(S.stems.name)}_${nm}`) : null;
  }
  if (kind === 'padrec') return S.padRec.ch ? audio(S.padRec.ch, `${tag()}_pads_${bpm}bpm`) : null;
  if (kind === 'beat') return audio(await renderBeat(exportSteps(), ALL), `FLIP_beat_${bpm}bpm_${lengthLabel()}`);
  if (kind === 'drums') return audio(await renderBeat(exportSteps(), { drums: true, mutes: true }), `FLIP_drums_${bpm}bpm_${lengthLabel()}`);
  if (!S.keys.result) return null;
  const k = slug(KEYS.keyName(currentKey()));
  if (kind === 'keys') return audio(await renderBeat(Math.max(S.keys.result.bars * 16, exportSteps()), { keys: true }), `FLIP_keys_${k}_${bpm}bpm`);
  if (kind === 'midi') return { data: KEYS.midiFile(S.keys.result, S.bpm, S.keys.layers), name: `FLIP_keys_${k}_${bpm}bpm.mid`, type: 'audio/midi' };
  return null;
}

export async function doExport(kind) {
  try {
    if (kind === 'kit') {
      await resumeAudio();
      if (!S.kitBuffers.length) S.kitBuffers = await DR.loadKit(S.ctx, S.kitId === 'custom' ? 'boombap' : S.kitId);
      const kitName = S.kitId === 'custom' ? 'Custom' : DR.KITS[S.kitId].name;
      const files = await Promise.all(S.kitBuffers.map(async (b, i) => {
        const r = await encode(DSP.getChannels(b), b.sampleRate);
        return { name: `${slug(kitName)}_${i + 1}_${slug(S.labels[i])}.${r.ext}`, data: r.data };
      }));
      download(DSP.makeZip(files), `FLIP_${slug(kitName)}_kit.zip`);
      return toast('Drum kit exported.');
    }
    if (kind === 'beat' || kind === 'drums') {
      const ch = await renderBeat(exportSteps(), kind === 'beat' ? ALL : { drums: true, mutes: true });
      const r = await encodeBlob(ch);
      download(r.blob, `FLIP_${kind}_${Math.round(S.bpm)}bpm_${lengthLabel()}.${r.ext}`);
      return toast(`${kind === 'beat' ? 'Beat' : 'Drums'} exported (${songOn() ? 'whole song' : `${exportSteps() / 16} bars`}, ${r.ext.toUpperCase()}).`);
    }
    if (kind === 'tracks') {
      const steps = exportSteps();
      const parts: [string, StepOpts][] = ROWS.map((_r, ri): [string, StepOpts] => [`${ri + 1}_${slug(S.labels[ri])}`, { drums: true, drumRow: ri }])
        .concat([['7_chops', { chops: true }], ['8_sample_loop', { loop: true }], ['9_keys', { keys: true }]] as [string, StepOpts][]);
      const files = [];
      for (const [name, opts] of parts) {
        lcdMsg(`RENDERING ${name.toUpperCase()}…`, true);
        const ch = await renderBeat(steps, opts, { noise: false });
        if (!isSilent(ch)) { const r = await encode(ch); files.push({ name: `${name}.${r.ext}`, data: r.data }); }
      }
      if (S.fx.lofi.on && (S.fx.lofi.crackle || S.fx.lofi.hiss)) {
        const r = await encode(await renderBeat(steps, {}));
        files.push({ name: `10_vinyl_noise.${r.ext}`, data: r.data });
      }
      download(DSP.makeZip(files), `FLIP_tracks_${Math.round(S.bpm)}bpm_${lengthLabel()}.zip`);
      return toast(`${files.length} track stems exported. They line up from bar 1 in any DAW.`);
    }
    if (kind === 'midipack') {
      await resumeAudio();
      const files = [{ name: `FLIP_beat_${Math.round(S.bpm)}bpm.mid`, data: midiPack() }];
      if (S.procBuf) {
        for (let i = 0; i <= S.markers.length; i++) {
          const r = await encode(await renderPad(i));
          files.push({ name: `chops/${noteName(36 + i)}_${36 + i}_chop${String(i + 1).padStart(2, '0')}.${r.ext}`, data: r.data });
        }
      }
      if (!S.kitBuffers.length) S.kitBuffers = await DR.loadKit(S.ctx, S.kitId === 'custom' ? 'boombap' : S.kitId);
      const gm = gmNotes();
      for (let ri = 0; ri < S.kitBuffers.length; ri++) {
        const b = S.kitBuffers[ri];
        const r = await encode(DSP.getChannels(b), b.sampleRate);
        files.push({ name: `drums/GM${gm[ri]}_${slug(S.labels[ri])}.${r.ext}`, data: r.data });
      }
      download(DSP.makeZip(files), `FLIP_MIDI_pack_${Math.round(S.bpm)}bpm.zip`);
      return toast('MIDI pack exported: chops on C1 and up, drums on GM notes, plus all the audio files.');
    }
    if (kind === 'keys' || kind === 'midi') {
      if (!S.keys.result) return toast('Go to KEYS and press GENERATE first.');
      if (kind === 'midi') {
        const bytes = KEYS.midiFile(S.keys.result, S.bpm, S.keys.layers);
        download(new Blob([bytes], { type: 'audio/midi' }), `FLIP_keys_${slug(KEYS.keyName(currentKey()))}_${Math.round(S.bpm)}bpm.mid`);
        return toast('Keys MIDI exported. Drag it into your DAW.');
      }
      const ch = await renderBeat(Math.max(S.keys.result.bars * 16, exportSteps()), { keys: true });
      const r = await encodeBlob(ch);
      download(r.blob, `FLIP_keys_${slug(KEYS.keyName(currentKey()))}_${Math.round(S.bpm)}bpm.${r.ext}`);
      return toast(`Keys exported (${r.ext.toUpperCase()}).`);
    }
    if (kind === 'stems') {
      if (!S.stems.result) return toast('Go to STEMS and press SPLIT first.');
      const files = await Promise.all(STEMS.NAMES.map(async (n) => {
        const r = await encode(S.stems.result[n]);
        return { name: `${slug(S.stems.name)}_${n}.${r.ext}`, data: r.data };
      }));
      download(DSP.makeZip(files), `${slug(S.stems.name)}_stems.zip`);
      return toast('Stems exported.');
    }
    if (kind === 'resample') return await resample();
    if (!S.src) return toast('Sample something first.');
    if (kind === 'raw') {
      const r = await encodeBlob(S.src);
      download(r.blob, `${tag()}_raw.${r.ext}`);
      return toast(`Raw capture exported (${r.ext.toUpperCase()}).`);
    }
    if (!S.procBuf) return toast('Still processing. Try again in a second.');
    if (kind === 'sample') {
      const withFx = S.fx.route.sample && FX.anyOn(S.fx);
      const r = await encodeBlob(await renderSampleFx());
      download(r.blob, `${tag()}${settingsTag()}${withFx ? '_fx' : ''}.${r.ext}`);
      return toast(`Sample exported${withFx ? ' with FX' : ''} (${r.ext.toUpperCase()}).`);
    }
    if (kind === 'chops') {
      const files = [];
      for (let i = 0; i <= S.markers.length; i++) {
        const r = await encode(await renderPad(i));
        files.push({ name: `${tag()}_chop${String(i + 1).padStart(2, '0')}.${r.ext}`, data: r.data });
      }
      download(DSP.makeZip(files), `${tag()}_chops.zip`);
      return toast(`${files.length} chop${files.length > 1 ? 's' : ''} exported as they sound on the pads.`);
    }
  } catch (e) {
    console.error('[FLIP]', e);
    toast('Export failed: ' + e.message);
  }
}
async function resample() {
  if (S.playing) stopBeat();
  lcdMsg('RESAMPLING…', true);
  const steps = songOn() ? exportSteps() : patSteps(curPat());
  const ch = await renderBeat(steps, ALL);
  snapshot();
  S.loopSample = false;
  syncBeatControls();
  loadSample(ch, `Resample ${Math.round(S.bpm)}bpm`, { quiet: true, undoable: false });
  toast('Beat resampled into a new sample. Chop it, pitch it, play it. UNDO brings back the old one.');
}
