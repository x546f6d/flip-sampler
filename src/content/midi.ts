import { NPADS, clamp } from './config';
import { LEARN, S } from './state';
import { stopBeat, toggleBeat } from './sequencer';
import { padDown, padDownChromatic, padUp } from './live';
import { setBpm } from './kit';
import { $, $$, escapeHtml, shadow } from './ui/panel';
import { lcdMsg, toast } from './ui/updaters';
import { on } from './ui/wire';
import { panel } from './ui/window';

// ================================================================ MIDI controllers
const NOTE_N = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const nn = (n) => `${NOTE_N[n % 12]}${Math.floor(n / 12) - 2}`;
export const midiPrefs = {
  get: (): Promise<any> => new Promise((res) => { try { chrome.storage.local.get('crateMidi', (v) => res((v && v.crateMidi) || {})); } catch (e) { res({}); } }),
  set: (o) => { try { chrome.storage.local.set({ crateMidi: o }); } catch (e) { /* noop */ } },
};
const saveMidi = () => { const m = S.midi; midiPrefs.set({ auto: !!m.auto, padNotes: m.padNotes, vel: m.vel, mode: m.mode, map: m.map, clock: m.clock }); };
export async function connectMidi(quiet) {
  if (!navigator.requestMIDIAccess) { if (!quiet) toast('This browser has no Web MIDI. Use Chrome, Edge or Brave.'); return; }
  try {
    const access = await navigator.requestMIDIAccess({ sysex: false });
    const hook = () => {
      S.midi.inputs = [...access.inputs.values()];
      S.midi.inputs.forEach((inp) => (inp.onmidimessage = (e) => onMidi(e.data, e.timeStamp, false)));
      renderMidi();
    };
    access.onstatechange = hook;
    S.midi.direct = true; S.midi.blocked = false; S.midi.auto = true;
    hook(); saveMidi();
    if (!quiet) toast(S.midi.inputs.length ? `MIDI connected: ${S.midi.inputs.map((i) => i.name).join(', ')}.` : 'MIDI is on, but no controller found yet. Plug one in.');
  } catch (e) {
    S.midi.blocked = true;
    renderMidi();
    if (!quiet) toast('This page can’t open MIDI. Press OPEN MIDI BRIDGE instead.');
  }
}
let ledT = 0;
function midiBlink() {
  const l = $('.midi-led');
  l.classList.add('on');
  clearTimeout(ledT);
  ledT = setTimeout(() => l.classList.remove('on'), 90);
}
export function onMidi(data, ts, viaBridge) {
  const st = data[0];
  const hidden = S.view !== 'open' || document.hidden;
  if (hidden) {
    // always allow clock stop and note-off for held pads so nothing sticks when hidden
    if (st === 0xfc) { S.clockTicks = []; if (S.midi.clock === 'ext' && S.playing) stopBeat(); return; }
    const type = st & 0xf0, d1 = data[1], d2 = data[2] || 0;
    if ((type === 0x80 || (type === 0x90 && d2 === 0)) && S.held.has('n' + d1)) noteOff(d1);
    return;
  }
  if (viaBridge) {
    if (S.midi.direct && S.midi.inputs.length) return; // already hearing it directly
    if (!S.midi.bridge) { S.midi.bridge = true; renderMidi(); }
  }
  if (st === 0xf8) return clockTick(ts);
  if (st === 0xfa || st === 0xfb) { S.clockTicks = []; if (S.midi.clock === 'ext' && !S.playing) toggleBeat(); return; }
  if (st === 0xfc) { S.clockTicks = []; if (S.midi.clock === 'ext' && S.playing) stopBeat(); return; }
  if (st >= 0xf0) return;
  const type = st & 0xf0, d1 = data[1], d2 = data[2] || 0;
  midiBlink();
  if (type === 0x90 && d2 > 0) { S.midi.last = `NOTE ${nn(d1)} VEL ${d2}`; noteOn(d1, d2); }
  else if (type === 0x80 || type === 0x90) noteOff(d1);
  else if (type === 0xb0) { S.midi.last = `CC ${d1} = ${d2}`; ccIn(d1, d2); }
  else if (type === 0xe0) {
    const val = (((d2 << 7) | d1) - 8192) / 8192; // -1..+1 (±2 semitones)
    S.midi.pitchBend = Math.abs(val) < 0.01 ? 0 : val;
    S.midi.last = `BEND ${S.midi.pitchBend >= 0 ? '+' : ''}${(S.midi.pitchBend * 2).toFixed(1)}ST`;
    if (S.ctx) {
      const cents = S.midi.pitchBend * 200;
      const now = S.ctx.currentTime;
      Object.values(S.live.v.choke).forEach((list) => list.forEach((v) => v.setDetune?.(cents, now)));
    }
  }
  else return;
  const el = $('.midi-last');
  if (el) el.textContent = S.midi.last;
}
function noteOn(n, v) {
  if (S.learn && S.learn.target) return finishLearn('note:' + n);
  if (S.padLearn >= 0) {
    const i = S.padLearn;
    S.midi.padNotes = S.midi.padNotes.map((x) => (x === n ? -1 : x));
    S.midi.padNotes[i] = n;
    S.padLearn = i + 1 < NPADS ? i + 1 : -1;
    saveMidi(); renderMidi();
    lcdMsg(S.padLearn >= 0 ? `PAD ${i + 1} = ${nn(n)}. NOW HIT THE CONTROLLER PAD FOR PAD ${S.padLearn + 1}.` : 'ALL 16 PADS LEARNED.', S.padLearn >= 0);
    return;
  }
  const id = S.midi.map['note:' + n];
  if (id && LEARN.has(id)) return LEARN.get(id).apply(1, 'on');
  const vel = (S.fullLevel || S.midi.vel === 'full') ? 1 : Math.max(0.12, Math.pow(v / 127, 0.8));
  if (S.midi.mode === 'chromatic') {
    padDownChromatic(n, vel, 'n' + n);
    return;
  }
  const i = S.midi.padNotes.indexOf(n);
  if (i >= 0) padDown(i, vel, 'n' + n);
}
function noteOff(n) {
  const id = S.midi.map['note:' + n];
  if (id && LEARN.has(id)) return LEARN.get(id).apply(0, 'off');
  padUp('n' + n);
}
const ccLast = {};
function ccIn(c, v) {
  if (S.learn && S.learn.target) return finishLearn('cc:' + c);
  const id = S.midi.map['cc:' + c];
  if (!id || !LEARN.has(id)) return;
  const L = LEARN.get(id);
  if (L.kind === 'cont') L.apply(v / 127, 'cc');
  else {
    const was = (ccLast[c] || 0) >= 64, now = v >= 64;
    if (now && !was) L.apply(1, 'on'); else if (!now && was) L.apply(0, 'off');
  }
  ccLast[c] = v;
}
function clockTick(ts) {
  if (S.midi.clock !== 'ext') return;
  const t = S.clockTicks;
  if (t.length && (ts <= t[t.length - 1] || ts - t[t.length - 1] > 200)) t.length = 0;
  t.push(ts);
  if (t.length > 49) t.shift();
  if (t.length >= 25) {
    const per = (t[t.length - 1] - t[0]) / (t.length - 1);
    const bpm = 60000 / (per * 24);
    const next = clamp(Math.round(bpm * 10) / 10, 50, 200);
    if (bpm > 40 && bpm < 250 && Math.abs(next - S.bpm) > 0.25) setBpm(next, true);
  }
}
// MIDI learn: LEARN -> click a control -> move a knob / press a button on the controller
export function cancelLearn() {
  if (!S.learn && S.padLearn < 0) return;
  S.learn = null;
  S.padLearn = -1;
  panel.classList.remove('learning');
  $$('.target').forEach((el) => el.classList.remove('target'));
  renderMidi();
}
function toggleLearn() {
  if (S.learn) {
    S.learn = null;
    panel.classList.remove('learning');
    $$('.target').forEach((el) => el.classList.remove('target'));
    toast('MIDI LEARN off.');
  } else {
    S.learn = { target: null };
    S.padLearn = -1;
    panel.classList.add('learning');
    lcdMsg('MIDI LEARN: CLICK ANY KNOB, FADER OR BUTTON (DASHED OUTLINE) IN FLIP…', true);
  }
  renderMidi();
}
function pickLearnTarget(el) {
  const id = el.dataset.learn;
  if (!LEARN.has(id)) return;
  $$('.target').forEach((x) => x.classList.remove('target'));
  el.classList.add('target');
  S.learn.target = id;
  lcdMsg(`${LEARN.get(id).label}: NOW MOVE A KNOB OR PRESS A BUTTON/PAD ON YOUR CONTROLLER…`, true);
}
function finishLearn(key) {
  const id = S.learn.target;
  Object.keys(S.midi.map).forEach((k) => { if (S.midi.map[k] === id) delete S.midi.map[k]; });
  S.midi.map[key] = id;
  S.learn.target = null;
  $$('.target').forEach((x) => x.classList.remove('target'));
  saveMidi(); renderMidi();
  lcdMsg(`${key.startsWith('cc') ? 'CC ' + key.slice(3) : 'NOTE ' + nn(+key.slice(5))} → ${LEARN.get(id).label}. CLICK ANOTHER CONTROL, OR PRESS MIDI LEARN TO FINISH.`, true);
}
export function renderMidi() {
  const m = S.midi;
  const names = m.inputs.map((i) => i.name);
  const status = m.direct ? (names.length ? `CONNECTED: ${names.join(' · ')}` : 'MIDI ON · NO CONTROLLER FOUND')
    : m.bridge ? 'RECEIVING VIA MIDI BRIDGE' : m.blocked ? 'THIS PAGE CAN’T OPEN MIDI → USE OPEN MIDI BRIDGE' : 'NOT CONNECTED';
  $('.midi-status').innerHTML = `<span>${escapeHtml(status)}</span><span class="midi-last">${escapeHtml(m.last || '')}</span>`;
  $('.midi-connect').textContent = m.direct ? 'RECONNECT' : 'CONNECT MIDI';
  $$('.vel').forEach((b) => b.classList.toggle('on', b.dataset.vel === m.vel));
  $$('.mmode').forEach((b) => b.classList.toggle('on', b.dataset.mmode === m.mode));
  $$('.clk').forEach((b) => b.classList.toggle('on', b.dataset.clk === m.clock));
  $('.pad-learn').classList.toggle('on', S.padLearn >= 0);
  $('.midi-learn').classList.toggle('on', !!S.learn);
  const pm = $('.padmap');
  pm.innerHTML = '';
  for (let row = 3; row >= 0; row--) {
    for (let col = 0; col < 4; col++) {
      const i = row * 4 + col;
      const n = m.padNotes[i];
      const sp = document.createElement('span');
      sp.className = 'lcdbox' + (S.padLearn === i ? ' learning' : '');
      sp.textContent = `${i + 1}: ${n >= 0 ? nn(n) : '--'}`;
      pm.appendChild(sp);
    }
  }
  const ml = $('.maplist');
  const entries = Object.entries(m.map);
  ml.innerHTML = entries.length ? '' : '<div class="empty">NO MAPPINGS YET</div>';
  entries.forEach(([k, id]) => {
    const it = document.createElement('div');
    it.className = 'it';
    const L = LEARN.get(id);
    it.innerHTML = `<span>${k.startsWith('cc') ? 'CC ' + k.slice(3) : 'NOTE ' + nn(+k.slice(5))} → ${escapeHtml(L ? L.label : id)}</span>`;
    const del = document.createElement('button');
    del.className = 'k';
    del.textContent = 'DEL';
    del.addEventListener('click', () => { delete m.map[k]; saveMidi(); renderMidi(); });
    it.appendChild(del);
    ml.appendChild(it);
  });
}

export function initMidi() {
  // while learning, clicks pick a control instead of using it
  shadow.addEventListener('pointerdown', (e) => {
    if (!S.learn) return;
    const el = e.composedPath().find((n) => n.dataset && n.dataset.learn);
    if (!el) return;
    e.preventDefault(); e.stopPropagation();
    pickLearnTarget(el);
  }, true);
  shadow.addEventListener('click', (e) => {
    if (S.learn && e.composedPath().find((n) => n.dataset && n.dataset.learn)) { e.preventDefault(); e.stopPropagation(); }
  }, true);
  on('.midi-connect', 'click', () => connectMidi(false));
  on('.midi-bridge', 'click', () => {
    try { chrome.runtime.sendMessage({ type: 'crate-open-bridge' }); toast('MIDI bridge opened. Press CONNECT MIDI in that window and keep it open.'); } catch (e) { toast('Reload the page, then try again.'); }
  });
  on('.pad-learn', 'click', () => {
    if (S.learn) toggleLearn();
    S.padLearn = S.padLearn >= 0 ? -1 : 0;
    renderMidi();
    if (S.padLearn >= 0) lcdMsg('LEARN PADS: HIT THE CONTROLLER PAD YOU WANT AS PAD 1 (BOTTOM-LEFT)…', true); else toast('Pad learning stopped.');
  });
  on('.pad-reset', 'click', () => { S.midi.padNotes = Array.from({ length: 16 }, (_, i) => 36 + i); saveMidi(); renderMidi(); toast('Pads mapped to notes C1–D#2 (36–51), the usual pad-controller default.'); });
  $$('.vel').forEach((b) => b.addEventListener('click', () => { S.midi.vel = b.dataset.vel; saveMidi(); renderMidi(); }));
  $$('.mmode').forEach((b) => b.addEventListener('click', () => {
    S.midi.mode = b.dataset.mmode;
    saveMidi(); renderMidi();
    toast(S.midi.mode === 'chromatic' ? 'MIDI CHROMATIC: play the selected pad across your MIDI keyboard (C3 = 0 st).' : 'MIDI PADS: notes C1–D#2 trigger pads 1–16.');
  }));
  $$('.clk').forEach((b) => b.addEventListener('click', () => { S.midi.clock = b.dataset.clk; S.clockTicks = []; saveMidi(); renderMidi(); }));
  on('.midi-learn', 'click', toggleLearn);
  on('.learn-clear', 'click', () => { S.midi.map = {}; saveMidi(); renderMidi(); toast('All MIDI mappings cleared.'); });
}
