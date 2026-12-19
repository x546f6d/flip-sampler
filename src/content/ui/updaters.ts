import { FORMATS, VINTAGE, fmt, fmtClock, rateHz } from '../config';
import { S } from '../state';
import { songOn } from '../sequencer';
import { $, $$, shadow } from './panel';
import { renderPads } from './pads';
import { syncAllDragReady } from './drag';
import { fxKnobs } from './knobs';
import { renderPatButtons } from './grid';
import { updatePadRecUI } from '../padrec';

// ---------------- small updaters
export function updateInfo() {
  const el = $('.sel-info');
  if (!S.src) { el.textContent = '--'; return; }
  const raw = ((S.sel[1] - S.sel[0]) * S.src[0].length) / S.sr;
  const out = S.procBuf ? S.procBuf.duration : raw;
  el.textContent = `${fmt(raw)} SELECTED${Math.abs(out - raw) > 0.005 ? ` → ${fmt(out)}` : ''} · ${S.markers.length + 1} PAD${S.markers.length ? 'S' : ''}`;
}
export function setBusy(b) { S.busy = b; $('.lcd-busy').classList.toggle('on', b); }
export function updateCaptureUI() {
  $('.capture').classList.toggle('on', S.recording);
  $('.capture').textContent = S.recording ? '■ STOP' : '● CAPTURE';
  $('.lcd-rec').textContent = S.recording ? `●CAP ${fmtClock(S.recLen / S.sr)}` : '';
}
export function updateListenDot() { $$('.dot').forEach((d) => d.classList.toggle('on', S.listening)); }
export function updateTransport() {
  $('.play').textContent = S.preview ? '■ STOP' : '▶ PREVIEW';
  $('.t-play').textContent = S.playing ? '■ STOP' : '▶ PLAY';
  $('.kplay').textContent = S.playing ? '■ STOP' : '▶ PLAY';
  $('.t-rec').classList.toggle('on', S.rec.armed);
  $('.t-rec').classList.toggle('blink', S.rec.armed && S.playing);
  $('.t-click').classList.toggle('on', S.click);
  const cr = $('.t-crate');
  if (cr) cr.value = String(S.clickRate || 4);
  const cnt = $('.t-cnt');
  if (cnt) cnt.classList.toggle('on', S.countIn);
  $('.t-song').classList.toggle('on', S.song.on);
  renderPatButtons();
}
let toastTimer = 0;
export function lcdMsg(msg: string, sticky = false) {
  const t = $('.lcd-msg');
  t.textContent = msg.toUpperCase();
  clearTimeout(toastTimer);
  if (!sticky) toastTimer = setTimeout(() => { t.textContent = 'READY.'; }, 5200);
}
export const toast = (m) => lcdMsg(m, false);

export function syncSampleControls() {
  $('.pitch').value = S.pitch; $('.speed').value = S.speed; $('.filter').value = S.filter; $('.rate').value = S.rate; $('.bits').value = S.bits;
  $('.pitch-v').textContent = `${S.pitch > 0 ? '+' : ''}${(+S.pitch).toFixed(S.pitch % 1 ? 1 : 0)} ST`;
  $('.speed-v').textContent = `${(+S.speed).toFixed(S.speed % 1 ? 1 : 0)}%`;
  $('.filter-v').textContent = S.filter >= 100 ? 'OPEN' : `${Math.round(150 * Math.pow(2, (S.filter / 100) * 7))}HZ`;
  $('.rate-v').textContent = S.rate >= 100 ? 'OFF' : `${(rateHz(S.rate) / 1000).toFixed(1)}K`;
  $('.bits-v').textContent = S.bits >= 16 ? 'OFF' : `${S.bits}-BIT`;
  $('.rev').classList.toggle('on', S.reverse);
  $('.loopp').classList.toggle('on', S.loopPreview);
  $('.vinyl').classList.toggle('on', S.link);
  $('.hq').classList.toggle('on', S.hq);
  $('.fkeep').classList.toggle('on', S.formant);
  $('.formant-shift').value = S.formantShift;
  $('.formant-v').textContent = S.formant ? `${S.formantShift > 0 ? '+' : ''}${S.formantShift} ST` : 'FOLLOW';
  // HQ and KEEP VOICE only matter when pitch and speed are separate
  ['.hq', '.fkeep', '.formant-shift'].forEach((c) => ($(c).disabled = S.link));
  $('.formant-shift').disabled = S.link || !S.formant;
  const vi = VINTAGE.findIndex(([, r, b]) => Math.abs(r - S.rate) <= 1 && b === S.bits);
  $('.vintage').textContent = `VINTAGE: ${vi >= 0 ? VINTAGE[vi][0] : 'CUSTOM'}`;
}
export function syncBeatControls() {
  const bpm = $('.t-bpm');
  if (shadow.activeElement !== bpm) bpm.value = S.bpm;
  $('.lcd-bpm').textContent = `${S.bpm.toFixed(1).padStart(5, '0')} BPM`;
  $('.swing').value = S.swing; $('.swing-v').textContent = `${S.swing}%`;
  $('.hum').value = S.humanize; $('.hum-v').textContent = `${S.humanize}MS`;
  $('.loops').classList.toggle('on', S.loopSample);
  $('.bars').value = String(S.loopBars);
  $('.dvol').value = S.drumVol; $('.svol').value = S.sampleVol; $('.kvol').value = S.keysVol;
  const cv = $('.cvol'); if (cv) cv.value = S.clickVol;
  $('.ebars').value = String(S.exportBars);
  const fi = FORMATS.formatInfo(S.exportFormat);
  const efmt = $('.efmt');
  if (efmt) efmt.value = fi.id;
  $$('.k.exp[data-audio-exp] i').forEach((el) => { el.textContent = `.${fi.ext.toUpperCase()}`; });
  $('.ebars-note').textContent = songOn() ? 'SONG IS ON: EXPORTS THE WHOLE SONG' : 'FILES GO TO DOWNLOADS';
  syncAllDragReady();
  $('.recq').value = String(S.rec.q);
  if (S.mix) { S.mix.drumBus.gain.value = S.drumVol; S.mix.sampleBus.gain.value = S.sampleVol; S.mix.keysBus.gain.value = S.keysVol; }
}
export function syncFxControls() {
  fxKnobs.forEach((k) => k.render());
  $$('.fxon').forEach((b) => { b.classList.toggle('on', S.fx[b.dataset.mod].on); b.closest('.module').classList.toggle('lit', S.fx[b.dataset.mod].on); });
  $$('.rt').forEach((b) => b.classList.toggle('on', !!S.fx.route[b.dataset.route]));
  $$('.sct').forEach((b) => b.classList.toggle('on', !!S.fx.side[b.dataset.sc]));
}
export function syncPerform() {
  $$('.bank').forEach((b) => b.classList.toggle('on', b.dataset.bank === S.bank));
  $('.lv').classList.toggle('on', S.levels.on);
  $('.lv-p').value = S.levels.param;
  $('.nr').classList.toggle('on', S.nr.on);
  $('.nr-r').value = String(S.nr.rate);
  const fl = $('.full-lv');
  if (fl) fl.classList.toggle('on', S.fullLevel);
  const er = $('.hold-erase');
  if (er) er.classList.toggle('on', S.erasing);
  const nvp = $('.nv-p'), nvv = $('.nv-val'), nvTxt = $('.nv-v');
  if (nvp) nvp.value = S.nv.param;
  if (nvv) { nvv.value = String(S.nv.val); nvv.disabled = S.nv.param === 'off'; }
  if (nvTxt) {
    if (S.nv.param === 'off' || S.nv.val === 0) nvTxt.textContent = S.nv.param === 'off' ? 'OFF' : '0';
    else if (S.nv.param === 'tune') { const st = Math.round((S.nv.val / 100) * 12); nvTxt.textContent = `${st > 0 ? '+' : ''}${st}ST`; }
    else { const d = Math.round((S.nv.val / 100) * 60); nvTxt.textContent = `${d > 0 ? '+' : ''}${d}`; }
  }
  renderPads();
}

export function initUiUpdaters() {
  setInterval(() => { if (S.recording) updateCaptureUI(); if (S.padRec.recording) updatePadRecUI(); }, 250);
  setInterval(() => { if (S.view !== 'hidden' && S.ctx) updateListenDot(); }, 700);
}
