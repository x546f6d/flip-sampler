import CSS from '../../lib/style';
import { DR, FORMATS, KEYS, MAX_STEM_SECONDS, NR_OPTS, PATS, PERF, Q_OPTS } from '../config';

export let host;
export let shadow;
export const $ = (s: string): any => shadow.querySelector(s);
export const $$ = (s: string): any[] => [...shadow.querySelectorAll(s)];
export const escapeHtml = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
let KEY_OPTS;
let STYLE_OPTS;
let SOUND_OPTS;
const opts = (list) => list.map(([l], i) => `<option value="${i}">${l}</option>`).join('');
export const LED = '<i class="led"></i>';
const EXPORTS: [string, string, string, string, boolean?][] = [
  ['sample', 'SAMPLE', 'Selection with pitch, speed, crunch (+FX)', '.WAV', true], ['chops', 'CHOPS', 'Each pad as it sounds', '.ZIP'], ['stems', 'STEMS', 'Split drums / bass / vocals / music', '.ZIP'],
  ['beat', 'BEAT', 'Everything, loop-ready', '.WAV', true], ['tracks', 'TRACKS', 'Every drum, chops, loop, keys as stems', '.ZIP'], ['drums', 'DRUMS', 'Drum parts only', '.WAV', true],
  ['midipack', 'MIDI PACK', 'Beat as MIDI + chops & drum WAVs', '.ZIP'], ['keys', 'KEYS', 'Generated chords / melody / bass', '.WAV', true], ['midi', 'KEYS MIDI', 'Generated parts for your DAW', '.MID'],
  ['kit', 'DRUM KIT', 'The kit’s one-shots', '.ZIP'], ['raw', 'RAW', 'The untouched capture', '.WAV', true], ['resample', 'RESAMPLE', 'Bounce the beat into a new sample', '↺'],
];

export function initUiPanel() {

  // ================================================================ UI
  host = document.createElement('div');
  host.id = 'crate-sampler-host';
  host.style.cssText = 'position:fixed;top:0;left:0;width:0;height:0;z-index:2147483600;';
  shadow = host.attachShadow({ mode: 'open' });

  KEY_OPTS = ['<option value="auto">AUTO</option>']
    .concat([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].flatMap((t) => ['minor', 'major'].map((m) => `<option value="${t}:${m}">${KEYS.NOTE[t]} ${m === 'major' ? 'MAJ' : 'MIN'}</option>`))).join('');
  STYLE_OPTS = `<option value="auto">KIT</option>${Object.keys(DR.KITS).map((k) => `<option value="${k}">${DR.KITS[k].name.toUpperCase()}</option>`).join('')}`;
  SOUND_OPTS = `<option value="auto">AUTO</option>${[['keys', 'E.PIANO'], ['pad', 'PAD'], ['organ', 'ORGAN'], ['pluck', 'PLUCK'], ['flute', 'FLUTE']].map(([v, l]) => `<option value="${v}">${l}</option>`).join('')}`;

  shadow.innerHTML = `
  <style>${CSS}</style>
  <button class="pill" title="Open FLIP Sampler (Alt+Shift+S)"><i class="led dot"></i><b>FLIP</b><span class="pill-x" title="Hide">×</span></button>
  <section class="panel" hidden role="region" aria-label="FLIP sampler">
    <header>
      <div class="brand"><i class="led dot" title="Lit = hearing the video"></i><b>FLIP</b><small>BROWSER SAMPLER</small></div>
      <div class="vents"></div>
      <div class="hist"><button class="h-undo" title="Undo (Ctrl+Z)" aria-label="Undo" disabled>↶</button><button class="h-redo" title="Redo (Ctrl+Shift+Z)" aria-label="Redo" disabled>↷</button></div>
      <button class="wide-btn" title="Wide 2-column MPC layout: pads always visible on the right">${LED}WIDE</button>
      <button class="pro-btn" title="PRO shows every feature. Off = simple mode.">${LED}PRO</button>
      <div class="win"><button class="min" title="Minimise">–</button><button class="close" title="Hide (toolbar icon brings it back)">×</button></div>
    </header>
    <div class="workspace">
    <div class="col-main">
    <div class="bezel">
      <div class="lcd">
        <div class="lcd-top"><span class="lcd-mode">SAMPLE</span><span class="lcd-key">KEY --</span><span class="lcd-pos">PAT A</span><span class="lcd-bpm">090.0 BPM</span><span class="lcd-rec"></span><span class="lcd-save"></span></div>
        <div class="lcd-screen">
          <canvas class="wave" role="img" aria-label="Waveform. Drag to select, double-click to add a chop, right-click a chop to remove it, or drop a local audio file."></canvas>
          <div class="lcd-empty">PLAY A VIDEO &gt; PRESS CAPTURE<br>GRAB LAST 15S · OR DROP AUDIO FILE</div>
          <div class="lcd-drop">DROP AUDIO FILE TO SAMPLE</div>
          <div class="lcd-busy">WORKING…</div>
        </div>
        <canvas class="overview" title="Overview: click or drag to move the zoomed view"></canvas>
        <div class="lcd-msg" role="status" aria-live="polite">READY.</div>
      </div>
    </div>
    <div class="under-lcd"><span class="sel-info">--</span><span class="grow"></span>
      <button class="k xs snap" title="Snap cuts to zero crossings (no clicks)">${LED}SNAP</button>
      <button class="k xs z-out" title="Zoom out">−</button><button class="k xs z-in" title="Zoom in">+</button>
      <button class="k xs z-sel" title="Zoom to selection">SEL</button><button class="k xs z-fit" title="Show everything">FIT</button></div>
    <div class="under-lcd hint">DRAG SELECT · DBL-CLICK CHOP · ←/→ NUDGE · WHEEL ZOOM · DROP WAV/MP3 ON LCD</div>

    <nav class="modes">
      ${['sample', 'pad', 'stems', 'beat', 'fx', 'keys', 'midi', 'disk'].map((m) => `<button data-tab="${m}"${['sample', 'beat', 'disk'].includes(m) ? '' : ' class="pro"'}>${LED}<span>${m.toUpperCase()}</span></button>`).join('')}
    </nav>
    <div class="transport">
      <button class="k dark t-play" title="Play / stop (Space)">▶ PLAY</button>
      <button class="k red t-rec" title="Arm recording: pad hits while playing are recorded into the pattern">${LED}REC</button>
      <button class="k sm t-tap" title="Tap 4 times to set the tempo">TAP</button>
      <input type="number" class="lcdbox t-bpm" min="50" max="200" step="0.1" title="BPM"><span class="lbl">BPM</span>
      <button class="k sm t-click" title="Metronome (ticks during PLAY and during REC PADS)">${LED}CLICK</button>
      <select class="lcdsel t-crate" aria-label="Metronome note division" title="Metronome note division: 1/4 = quarter note, 1/8 = eighth note, 1/2 = half note"><option value="4">1/4</option><option value="2">1/8</option><option value="8">1/2</option></select>
      <button class="k sm t-song pro" title="Play the song chain instead of one pattern">${LED}SONG</button>
      <span class="grow"></span>
      <span class="lcdbox t-pos">A 1.1</span>
    </div>

    <!-- SAMPLE -->
    <div class="page" data-page="sample">
      <div class="row compact">
        <button class="k red capture" title="Records the video’s audio. Starts it if paused.">● CAPTURE</button>
        <button class="k grab" title="Grab the last 15 seconds that played">LAST 15S</button>
        <button class="k sm auto-2b" title="Smart 2-bar auto-grab: detects tempo and frames a 2-bar loop (or use TAP anytime)">2B</button>
        <button class="k sm auto-4b" title="Smart 4-bar auto-grab: detects tempo and frames a 4-bar loop (or use TAP anytime)">4B</button>
        <select class="lcdsel recent" title="Recent samples"><option value="">RECENT SAMPLES</option></select>
      </div>
      <div class="row compact marks-row">
        <button class="k xs mark-add" title="Bookmark current video timestamp so you can jump back anytime">+ MARK</button>
        <div class="mark-list"></div>
      </div>
      <div class="row compact">
        <button class="k dark play" title="Preview (P)">▶ PREVIEW</button>
        <button class="k loopp">${LED}LOOP</button>
        <button class="k rev">${LED}REVERSE</button>
        <span class="grow"></span>
        <button class="k crate-add" title="Keep this selection, as it sounds, in your crate (DISK page)">+ CRATE</button>
        <button class="k crop" title="Keep only the selection">CROP</button>
        <button class="k undo" title="Undo (Ctrl+Z). Redo: ↷ at the top, or Ctrl+Shift+Z">UNDO</button>
      </div>
      <div class="box faders">
        <label class="fd"><span class="lbl">PITCH</span><input type="range" class="pitch" aria-label="Pitch" min="-12" max="12" step="0.1"><em class="lcdbox pitch-v"></em></label>
        <label class="fd"><span class="lbl">SPEED</span><input type="range" class="speed" aria-label="Speed" min="50" max="200" step="0.5"><em class="lcdbox speed-v"></em></label>
        <label class="fd"><span class="lbl">FILTER</span><input type="range" class="filter" aria-label="Filter" min="0" max="100" step="1"><em class="lcdbox filter-v"></em></label>
        <label class="fd pro fmt-fd"><span class="lbl">FORMANT</span><input type="range" class="formant-shift" aria-label="Formant shift" min="-12" max="12" step="1" title="With KEEP VOICE on: move the voice's character up or down on its own"><em class="lcdbox formant-v"></em></label>
        <label class="fd pro"><span class="lbl">RATE</span><input type="range" class="rate" min="0" max="100" step="1" title="Sample-rate crunch: lower = grittier"><em class="lcdbox rate-v"></em></label>
        <label class="fd pro"><span class="lbl">BITS</span><input type="range" class="bits" aria-label="Bits" min="4" max="16" step="1"><em class="lcdbox bits-v"></em></label>
        <div class="row compact">
          <button class="k vinyl" title="On: pitch and speed move together like a record. Off: change them separately.">${LED}VINYL</button>
          <button class="k norm" title="Normalize sample loudness to -0.5 dB (undoable)">NORM</button>
          <button class="k sreset" title="Reset sample pitch, speed, filter, crunch, reverse & selection (undoable)">RESET</button>
          <button class="k vintage pro" title="Classic sampler crunch presets">VINTAGE: OFF</button>
          <button class="k hq pro" title="VINYL off: smoother pitch / stretch on chords, pads and voices (a little softer on drums)">${LED}HQ</button>
          <button class="k fkeep pro" title="VINYL off: pitched vocals keep their natural voice instead of going chipmunk / giant">${LED}KEEP VOICE</button>
          <small class="note">VINYL = PITCH + SPEED LINKED</small>
        </div>
      </div>
    </div>

    <!-- PAD -->
    <div class="page" data-page="pad" hidden>
      <div class="pad-top">
        <div class="pads tiny edit-pads"></div>
        <div class="pad-side">
          <div class="pad-title">PAD 01</div>
          <div class="row"><span class="lbl">MODE</span>${['oneshot', 'gate', 'loop'].map((m) => `<button class="k sm pm" data-mode="${m}">${LED}${m === 'oneshot' ? 'ONE-SHOT' : m.toUpperCase()}</button>`).join('')}</div>
          <div class="row compact"><span class="lbl">CHOKE</span>${[0, 1, 2, 3, 4].map((c) => `<button class="k xs pc" data-choke="${c}">${c || 'OFF'}</button>`).join('')}
            <span class="grow"></span><span class="lbl">LAYER</span><select class="lcdsel player" aria-label="Simultaneous layer pad" title="Also trigger another pad at the same time (MPC Simultaneous Play)"><option value="0">OFF</option>${Array.from({ length: 16 }, (_, k) => `<option value="${k + 1}">P${k + 1}</option>`).join('')}</select></div>
          <div class="row"><button class="k sm prev">${LED}REVERSE</button><span class="grow"></span><button class="k sm crate-pad" title="Keep this pad, as it sounds, in your crate">+ CRATE</button><button class="k sm pcopy">COPY TO ALL</button><button class="k sm preset">RESET</button></div>
        </div>
      </div>
      <div class="module"><div class="mod-head"><span class="lbl">PITCH · LEVEL</span></div><div class="knobs" data-grp="lvl"></div></div>
      <div class="module"><div class="mod-head"><span class="lbl">ENVELOPE</span></div><div class="knobs" data-grp="env"></div></div>
      <div class="module"><div class="mod-head"><span class="lbl">FILTER</span><small class="note">ENV = SWEEP ON HIT · LFO = WOBBLE</small></div><div class="knobs" data-grp="flt"></div></div>
      <div class="row drag-row"><span class="lbl" title="Drag this pad straight into your DAW. Click = download">DRAG TO DAW</span><div class="drag-chips drag-pad"></div></div>
      <p class="note para">ONE-SHOT PLAYS THE WHOLE CHOP. GATE PLAYS WHILE YOU HOLD. LOOP REPEATS WHILE YOU HOLD. PADS IN THE SAME CHOKE GROUP CUT EACH OTHER OFF.</p>
    </div>

    <!-- STEMS -->
    <div class="page" data-page="stems" hidden>
      <div class="row"><button class="k red split" title="Quick split: a few seconds, no download">SPLIT SELECTION</button><button class="k ai-split" title="Cleaner split with an AI model (one-time download)">AI SPLIT</button><small class="note stem-of">UP TO ${MAX_STEM_SECONDS} S · RUNS ON YOUR COMPUTER</small></div>
      <div class="box ai-consent" hidden>
        <p class="note para">AI SPLIT USES META’S HTDEMUCS MODEL: A ONE-TIME 98 MB DOWNLOAD FROM NPMJS.COM (170 MB IN YOUR BROWSER’S STORAGE), CHECKED, THEN KEPT FOR NEXT TIME. IT RUNS ON YOUR GRAPHICS CARD IF THE BROWSER CAN, OTHERWISE ON THE CPU (SLOW). THE MODEL IS FOR PERSONAL, NON-COMMERCIAL USE.</p>
        <div class="row"><button class="k red ai-get">DOWNLOAD MODEL</button><button class="k ai-no">NOT NOW</button></div>
      </div>
      <div class="row"><small class="note ai-status"></small><span class="grow"></span><button class="k xs ai-forget" hidden>REMOVE MODEL</button></div>
      <div class="box strips"></div>
      <div class="row">
        <button class="k dark stem-play">▶ PREVIEW</button>
        <button class="k stem-use" title="Make the stems you hear your new sample (undoable)">USE AS SAMPLE</button>
        <span class="grow"></span><button class="k stem-exp">EXPORT .ZIP</button>
      </div>
      <div class="row drag-row"><span class="lbl" title="Drag any stem straight into your DAW. Click = download">DRAG TO DAW</span><div class="drag-chips drag-stems"></div></div>
      <p class="note para">SPLIT SELECTION = QUICK, NO DOWNLOAD, SOME BLEED (VOCALS NEED A STEREO MIX). AI SPLIT = MUCH CLEANER, UP TO 60 S, ONE-TIME MODEL DOWNLOAD. TIP: MUTE DRUMS → USE AS SAMPLE FOR A DRUMLESS LOOP.</p>
    </div>

    <!-- BEAT -->
    <div class="page" data-page="beat" hidden>
      <div class="module perform pro"><div class="mod-head"><span class="lbl">PERFORM</span><small class="note">HOLD BUTTONS · ALSO ON PAD BANK C · LIVE ONLY</small></div>
        <div class="row perf-row"><div class="knobs perf-knob"></div>
          <button class="k hold" data-perf="tape" data-learn="hold.tape">TAPE<br>STOP</button>
          <div class="stuts"><span class="lbl">STUTTER</span><div class="row">${PERF.STUTTERS.map(([l], k) => `<button class="k sm hold" data-perf="s${k}" data-learn="hold.s${k}">${l}</button>`).join('')}</div></div>
        </div>
      </div>
      <div class="row">
        <label class="mini"><span class="lbl">SWING <em class="swing-v"></em></span><input type="range" class="swing" aria-label="Swing" min="50" max="75" step="1"></label>
        <label class="mini"><span class="lbl">HUMANIZE <em class="hum-v"></em></span><input type="range" class="hum" aria-label="Humanize" min="0" max="30" step="1"></label>
      </div>
      <div class="row kits"></div>
      <div class="row compact pat-row">
        <span class="lbl pro">PATTERN</span>${PATS.map((p) => `<button class="k sm patb pro" data-pat="${p}">${LED}${p}</button>`).join('')}
        <span class="lbl">BARS</span>${[1, 2, 4, 8].map((b) => `<button class="k xs barsb" data-bars="${b}">${b}</button>`).join('')}
        <span class="grow"></span>
        <select class="lcdsel copyto pro" aria-label="Copy pattern to"><option value="">COPY TO…</option>${PATS.map((p) => `<option value="${p}">PATTERN ${p}</option>`).join('')}</select>
      </div>
      <div class="row pages"><span class="lbl">SHOWING BAR</span>${[0, 1, 2, 3, 4, 5, 6, 7].map((b) => `<button class="k xs pageb" data-page="${b}">${b + 1}</button>`).join('')}</div>
      <div class="grid"></div>
      <div class="row lanes-row pro"><span class="lbl">STEP</span>${[['vel', 'VELOCITY'], ['prob', 'CHANCE'], ['roll', 'ROLL'], ['nudge', 'NUDGE']].map(([k, l]) => `<button class="k xs laneb" data-lane="${k}">${l}</button>`).join('')}
        <select class="lcdsel lane-track" aria-label="Track for the step lane"></select></div>
      <div class="lane pro" role="group" aria-label="Step lane: drag up and down to set each step"></div>
      <div class="note para">CLICK STEP = HIT · AGAIN = GHOST · AGAIN = OFF · DOT = RECORDED HIT · RIGHT COLUMN = SWING PER TRACK (G = GLOBAL). CLICK A NAME TO HEAR IT, DROP A WAV ON IT TO REPLACE.</div>
      <div class="chop-sel"><span class="lbl">CHOPS ROW PLAYS PAD</span><div class="chop-pads"></div></div>
      <div class="row compact">
        <span class="lbl">REC Q</span><select class="lcdsel recq" aria-label="Record quantize">${opts(Q_OPTS)}</select>
        <button class="k sm t-cnt" title="1-bar metronome count-in before recording starts">${LED}COUNT-IN</button>
        <span class="grow"></span>
        <button class="k sm undo-take">UNDO TAKE</button><button class="k sm erase">ERASE REC</button>
      </div>
      <div class="row"><span class="grow"></span><button class="k sm clear-pat">CLEAR ALL</button><button class="k sm groove" title="Load this kit’s example groove">GROOVE</button></div>
      <div class="row">
        <button class="k loops">${LED}LOOP SAMPLE</button>
        <select class="lcdsel bars"><option value="1">1 BAR</option><option value="2">2 BARS</option><option value="4">4 BARS</option><option value="8">8 BARS</option></select>
        <button class="k fit">FIT TO BPM</button><button class="k match">MATCH BPM</button>
      </div>
      <div class="row pro"><button class="k sgroove" title="Move the drums and chops to the timing of the sample (needs the sample in time: FIT or MATCH)">${LED}GROOVE FROM SAMPLE</button>
        <div class="groove-view" aria-hidden="true">${Array.from({ length: 16 }, () => '<i></i>').join('')}</div><small class="note groove-note"></small></div>
      <div class="row drag-row"><span class="lbl" title="Drag a chip onto a track in your DAW. Click = download">DRAG TO DAW</span><div class="drag-chips drag-beat"></div></div>
      <div class="row mixer">
        <label class="mini"><span class="lbl">DRUMS</span><input type="range" class="dvol" aria-label="Drums volume" min="0" max="1.5" step="0.01"></label>
        <label class="mini"><span class="lbl">SAMPLE</span><input type="range" class="svol" aria-label="Sample volume" min="0" max="1.5" step="0.01"></label>
        <label class="mini"><span class="lbl">KEYS</span><input type="range" class="kvol" aria-label="Keys volume" min="0" max="1.5" step="0.01"></label>
        <label class="mini"><span class="lbl">CLICK</span><input type="range" class="cvol" aria-label="Metronome click volume" min="0" max="1.5" step="0.01"></label>
      </div>
      <div class="row pro"><span class="lbl">LOOP</span><button class="mb wide" data-track="loop" data-learn="mute.loop">M</button><button class="sb wide" data-track="loop" data-learn="solo.loop">S</button>
        <span class="lbl">KEYS</span><button class="mb wide" data-track="keys" data-learn="mute.keys">M</button><button class="sb wide" data-track="keys" data-learn="solo.keys">S</button>
        <span class="grow"></span><button class="k sm unmute">UNMUTE ALL</button></div>
      <div class="sect pro">SONG</div>
      <div class="lcdstrip song-strip pro"></div>
      <div class="row pro">${PATS.map((p) => `<button class="k sm songadd" data-pat="${p}">+${p}</button>`).join('')}<button class="k sm songdel">⌫</button><button class="k sm songclr">CLEAR</button>
        <span class="grow"></span><small class="note">TURN ON SONG IN THE TRANSPORT TO PLAY IT</small></div>
      <input type="file" class="kit-file" aria-label="Your drum sounds" accept="audio/*,.wav,.mp3,.aif,.aiff,.flac,.ogg" multiple hidden>
    </div>

    <!-- FX -->
    <div class="page" data-page="fx" hidden>
      <div class="row box"><span class="lbl">FX ON</span>
        <button class="k rt" data-route="sample">${LED}SAMPLE</button><button class="k rt" data-route="drums">${LED}DRUMS</button><button class="k rt" data-route="keys">${LED}KEYS</button>
        <span class="grow"></span><button class="k sm fx-reset">RESET</button>
      </div>
      <div class="module" data-mod="sat"><div class="mod-head"><span class="lbl">SATURATION</span><button class="k sm fxon push" data-mod="sat">${LED}ON</button></div><div class="knobs"></div></div>
      <div class="module" data-mod="lofi"><div class="mod-head"><span class="lbl">LO-FI</span><small class="note">VINYL + TAPE</small><button class="k sm fxon push" data-mod="lofi">${LED}ON</button></div><div class="knobs"></div></div>
      <div class="module" data-mod="delay"><div class="mod-head"><span class="lbl">TAPE DELAY</span><small class="note">SYNCED TO BPM</small><button class="k sm fxon push" data-mod="delay">${LED}ON</button></div><div class="knobs"></div></div>
      <div class="module" data-mod="reverb"><div class="mod-head"><span class="lbl">REVERB</span><button class="k sm fxon push" data-mod="reverb">${LED}ON</button></div><div class="knobs"></div></div>
      <div class="module" data-mod="side"><div class="mod-head"><span class="lbl">SIDECHAIN</span><small class="note">KICK DUCKS</small>
        <button class="k xs sct" data-sc="sample">${LED}SAMPLE</button><button class="k xs sct" data-sc="keys">${LED}KEYS</button><button class="k sm fxon push" data-mod="side">${LED}ON</button></div><div class="knobs"></div></div>
      <p class="note para">DRAG A KNOB UP/DOWN · DOUBLE-CLICK TO RESET. FX ARE PRINTED INTO EXPORTS. CRACKLE + HISS ONLY RUN WHILE SOMETHING PLAYS.</p>
    </div>

    <!-- KEYS -->
    <div class="page" data-page="keys" hidden>
      <div class="row">
        <label class="pick"><span class="lbl">KEY</span><select class="lcdsel key-sel">${KEY_OPTS}</select></label>
        <label class="pick"><span class="lbl">STYLE</span><select class="lcdsel style-sel">${STYLE_OPTS}</select></label>
        <label class="pick"><span class="lbl">LENGTH</span><select class="lcdsel kbars"><option value="2">2 BARS</option><option value="4">4 BARS</option><option value="8">8 BARS</option></select></label>
      </div>
      <div class="row"><span class="lbl">CHORDS FROM</span><button class="k src" data-src="sample">${LED}YOUR SAMPLE</button><button class="k src" data-src="key">${LED}NEW IN KEY</button></div>
      <div class="box layers">
        <div class="layer"><button class="k lay" data-lay="chords">${LED}CHORDS</button><select class="lcdsel snd" data-part="chords">${SOUND_OPTS}</select></div>
        <div class="layer"><button class="k lay" data-lay="melody">${LED}MELODY</button><select class="lcdsel snd" data-part="melody">${SOUND_OPTS}</select></div>
        <div class="layer"><button class="k lay" data-lay="bass">${LED}BASS</button><small class="note">FOLLOWS THE CHORD ROOTS</small></div>
      </div>
      <div class="lcdstrip chord-strip">PRESS GENERATE</div>
      <div class="row"><button class="k red big-w gen">GENERATE</button><button class="k dark kplay">▶ PLAY</button><button class="k kmidi">MIDI ↓</button></div>
      <div class="row drag-row"><span class="lbl" title="Drag keys audio or MIDI straight into your DAW. Click = download">DRAG TO DAW</span><div class="drag-chips drag-keys"></div></div>
      <p class="note para">LISTENS TO YOUR SAMPLE (AFTER PITCH/SPEED) FOR KEY, TUNING AND CHORDS, THEN WRITES A PART THAT FITS. GENERATE AGAIN FOR A NEW IDEA.</p>
    </div>

    <!-- MIDI -->
    <div class="page" data-page="midi" hidden>
      <div class="row"><button class="k red midi-connect">CONNECT MIDI</button><button class="k midi-bridge" title="Opens a small window that passes your controller to FLIP">OPEN MIDI BRIDGE</button>
        <span class="grow"></span><span class="lbl">IN</span><i class="led midi-led"></i></div>
      <div class="lcdstrip midi-status">NOT CONNECTED</div>
      <div class="sect">PADS · KEYBOARD</div>
      <div class="row compact"><span class="lbl">MODE</span><button class="k sm mmode" data-mmode="pads" title="Notes C1–D#2 trigger pads 1–16">${LED}PADS</button><button class="k sm mmode" data-mmode="chromatic" title="Play the selected pad chromatically across your MIDI keyboard (C3 = original pitch) + pitch wheel">${LED}CHROMATIC</button>
        <span class="grow"></span><span class="lbl">VEL</span><button class="k xs vel" data-vel="on">${LED}ON</button><button class="k xs vel" data-vel="full">${LED}FULL</button></div>
      <div class="row"><button class="k pad-learn">${LED}LEARN PADS</button><button class="k sm pad-reset">RESET (C1–D#2)</button></div>
      <div class="padmap"></div>
      <div class="sect">KNOBS · FADERS · BUTTONS</div>
      <div class="row"><button class="k red midi-learn">${LED}MIDI LEARN</button><button class="k sm learn-clear">CLEAR ALL</button><span class="grow"></span><small class="note">LEARN → CLICK A CONTROL → MOVE IT ON YOUR CONTROLLER</small></div>
      <div class="plist maplist"></div>
      <div class="sect">SYNC</div>
      <div class="row"><span class="lbl">CLOCK</span><button class="k sm clk" data-clk="int">${LED}INTERNAL</button><button class="k sm clk" data-clk="ext">${LED}EXTERNAL (DAW)</button></div>
      <p class="note para">PADS MODE FOLLOWS THE CURRENT BANK (A CHOPS · B DRUMS · C PERFORM). CHROMATIC PLAYS THE SELECTED PAD ACROSS A MIDI KEYBOARD (C3 = 0 ST) WITH PITCH BEND. EXTERNAL CLOCK FOLLOWS YOUR DAW’S TEMPO AND START/STOP. IF CONNECT FAILS, USE THE MIDI BRIDGE.</p>
    </div>

    <!-- DISK -->
    <div class="page" data-page="disk" hidden>
      <div class="sect">PROJECTS</div>
      <div class="row"><span class="lbl">NAME</span><input type="text" class="lcdbox proj-name" maxlength="40" aria-label="Project name"><button class="k red psave">SAVE</button><button class="k pnew">NEW</button></div>
      <div class="plist projlist"></div>
      <div class="row"><button class="k pexp">EXPORT PROJECT FILE</button><button class="k pimp">IMPORT FILE</button><span class="grow"></span><small class="note">AUTOSAVES AS YOU WORK</small></div>
      <input type="file" class="proj-file" aria-label="Project file" accept=".zip" hidden>
      <div class="sect">CRATE <small class="note">SOUNDS YOU KEEP ACROSS PROJECTS · + CRATE ON SAMPLE / PAD ADDS ONE</small></div>
      <div class="row crate-tags"></div>
      <div class="plist cratelist"></div>
      <div class="sect">EXPORT</div>
      <div class="exports">${EXPORTS.map(([k, t, d, x, aud]) => `<button class="k exp${['stems', 'tracks', 'midipack', 'keys', 'midi', 'resample'].includes(k) ? ' pro' : ''}" data-exp="${k}"${aud ? ' data-audio-exp="1"' : ''}><b>${t}</b><span>${d}</span><i>${x}</i></button>`).join('')}</div>
      <div class="row compact"><span class="lbl">BEAT</span>
        <select class="lcdsel ebars" aria-label="Beat export length"><option value="1">1 BAR</option><option value="2">2 BARS</option><option value="4">4 BARS</option><option value="8">8 BARS</option><option value="16">16 BARS</option></select>
        <span class="lbl">FORMAT</span>
        <select class="lcdsel efmt" aria-label="Export format">${FORMATS.EXPORT_FORMATS.map((f) => `<option value="${f.id}">${f.label}</option>`).join('')}</select>
        <span class="grow"></span><small class="note ebars-note"></small>
      </div>
      <p class="note para">PROJECTS ARE STORED IN THIS BROWSER (YOUTUBE’S SITE STORAGE). CLEARING YOUTUBE’S SITE DATA REMOVES THEM, SO EXPORT A PROJECT FILE AS A BACKUP. CLEAR SAMPLES BEFORE RELEASING MUSIC THAT USES THEM.</p>
    </div>
    </div>
    <div class="col-pads">
      <div class="row perform pro compact">
        <button class="k sm bank" data-bank="A">${LED}A · CHOPS</button>
        <button class="k sm bank" data-bank="B">${LED}B · DRUMS</button>
        <button class="k sm bank" data-bank="C" title="Pads 1-9 mute tracks (Shift = solo), 12 tape stop, 13-16 stutter">${LED}C · PERFORM</button>
        <span class="grow"></span>
        <button class="k sm lv" title="Spread the selected pad over all 16 pads">${LED}16 LEVELS</button>
        <select class="lcdsel lv-p" aria-label="16 Levels parameter"><option value="tune">TUNE</option><option value="vol">VOLUME</option><option value="cutoff">FILTER</option><option value="decay">DECAY</option></select>
      </div>
      <div class="row perform pro compact">
        <button class="k sm nr" title="Hold a pad to retrigger it in time">${LED}NOTE REPEAT</button>
        <select class="lcdsel nr-r" aria-label="Note repeat rate">${opts(NR_OPTS)}</select>
        <span class="grow"></span>
        <button class="k sm hold-erase" title="Hold while playing (or hold Backspace) + hold any pad to erase its hits in real time">${LED}ERASE</button>
      </div>
      <div class="row nv-row pro compact">
        <span class="lbl" title="MPC Note Variation slider: modulate live hits & Note Repeat">VAR</span>
        <select class="lcdsel nv-p" aria-label="Note Variation parameter"><option value="off">OFF</option><option value="tune">TUNE</option><option value="cutoff">FILTER</option><option value="decay">DECAY</option><option value="attack">ATTACK</option></select>
        <input type="range" class="nv-val" aria-label="Note Variation slider" min="-100" max="100" step="1" value="0" title="Double-click to center">
        <em class="lcdbox nv-v">0</em>
      </div>
      <div class="row compact chop-row">
        <span class="lbl">CHOP</span>
        <button class="k xs chop-hit" title="Auto-detect hits">AUTO</button><button class="k xs chop-8">÷8</button><button class="k xs chop-16">÷16</button><button class="k xs chop-clr">CLEAR</button>
        <span class="grow"></span>
        <button class="k xs full-lv" title="Lock every pad hit to 100% velocity (keyboard, mouse & MIDI)">${LED}FULL LVL</button>
        <button class="k xs clr-rec" title="Clear all recorded pad hits in this pattern (undoable with Ctrl+Z)">CLR REC</button>
      </div>
      <div class="pads main-pads"></div>
      <div class="row compact padrec-row">
        <button class="k xs red pad-rec" title="Record live audio of the pads you play (no metronome bleed). Press again to stop.">${LED}REC PADS</button>
        <button class="k xs pad-rec-play" title="Play / stop your recorded pad audio" disabled>▶ PLAY</button>
        <button class="k xs pad-rec-load" title="Load your recorded pad audio into the green LCD as a new sample" disabled>→ SAMPLE</button>
        <button class="k xs pad-rec-clr" title="Clear recorded pad audio" disabled>CLEAR</button>
        <span class="grow"></span>
        <span class="padrec-drag"></span>
      </div>
      <div class="row drag-row"><span class="lbl" title="Drag a chip onto a track in FL Studio, Ableton, Logic… Click = download">DRAG TO DAW</span><div class="drag-chips drag-sample"></div></div>
      <small class="note">KEYS 1234 / QWER / ASDF / ZXCV · SHIFT = SOFT HIT<span class="pro"> · ←/→ NUDGE CHOP · ALT+←/→ END</span></small>
    </div>
    </div>
  </section>`;
}
