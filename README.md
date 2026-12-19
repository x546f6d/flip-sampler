# FLIP Sampler

A YouTube sampler inspired by the look of the AKAI MPC 2000. Play any video, grab the audio, chop it onto pads,
pitch it, change its speed, put drums under it, drag straight into your DAW or export in multiple formats (WAV 16/24/32-bit float, AIFF 24-bit, FLAC, OGG Opus, MIDI).
Works in Chrome, Brave and Edge (any Chromium browser).

## Install (about a minute)

1. **From a release zip**: unzip it somewhere you'll keep it (this folder already contains `manifest.json`).
   **From a git clone**: run `npm install && npm run build` first; the built extension is in the `dist` folder.
2. Open the extensions page:
   - Chrome: `chrome://extensions`
   - Brave: `brave://extensions`
   - Edge: `edge://extensions`
3. Turn on **Developer mode**.
4. Click **Load unpacked** and pick the unzipped folder (or `dist` if you built from source — the folder with `manifest.json`).
   If you change the code, run `npm run build` and press the reload icon on the extension.
5. Pin the extension, then open any YouTube video. A small **FLIP** button sits in the
   bottom-right corner. Click it, or press **Alt+Shift+S**, or click the toolbar icon.

## How to use it

FLIP opens in **simple mode**: just SAMPLE, BEAT and DISK with the essential controls. Press **PRO** in the
top bar to show everything below (pad editing, stems, FX, keys, MIDI, live recording, song mode, perform FX), and press **WIDE** for a 2-column MPC layout that keeps the 4×4 pads always visible on the right across every tab.

Styled after the AKAI MPC 2000: a green LCD shows your sample and messages, eight
navy mode keys switch pages, and the dark transport bar under them is always there:
**PLAY**, **REC** (records pad hits into the pattern), **TAP** tempo, **BPM**, **CLICK** (metronome) and **SONG**.

**Undo / redo** everything (the sample, chops, pads, patterns, FX, tempo): the ↶ ↷ buttons in the top bar,
or **Ctrl+Z / Ctrl+Shift+Z** (Cmd on Mac). Quick runs of edits, like dragging a knob, are one step.
**SAVING** blinks on the LCD until a change is stored in the browser.

**On the LCD**: drag-and-drop a local WAV/MP3/FLAC/OGG file straight onto the screen to slice it, scroll the mouse wheel to zoom, Shift+wheel (or a trackpad swipe) to scroll, click or drag
the thin overview strip to jump around, and use − + SEL FIT under the screen. **SNAP** (on by default) puts
every cut on a zero crossing so chops never click, and **← / →** nudges the active chop (`Shift` = larger step, `Alt` = end edge).

**SAMPLE**
- **CAPTURE** records the video; **LAST 15S** grabs what just played; **2B / 4B** smart auto-grab detects tempo and frames a 2-bar or 4-bar loop (manual **TAP** is always right there if you prefer). **+ MARK** saves YouTube timestamps per video so you can jump back instantly. **NORM** normalizes quiet samples to `-0.5 dB` (undoable). Drag on the LCD to pick your part, **CROP** to zoom in.
- **PITCH / SPEED / FILTER / RATE / BITS** (double-click to reset). **VINYL** links pitch + speed.
  **VINTAGE** cycles classic crunch settings (40K 12-bit, 26K 12-bit, 16K 8-bit).
- With VINYL off: **HQ** uses a smoother pitch/stretch engine (best on chords, pads and voices), and **KEEP VOICE**
  keeps a pitched vocal's natural character instead of chipmunk / giant; the **FORMANT** fader then moves the
  voice's character up or down on its own.
- **DRAG TO DAW**: drag the SAMPLE chip or a pad number straight onto a track in FL Studio, Ableton, Logic… without exporting
  (click a chip to download it instead; chips show a green accent once ready). Drag chips are also available on **PAD** (current pad), **STEMS** (each split stem), **BEAT** (BEAT, DRUMS, KEYS, KEYS MIDI), **KEYS** (KEYS, KEYS MIDI), and **DISK → CRATE**.
- **+ CRATE** keeps the selection (or, on PAD, the pad) in your crate on the DISK page.
- **AUTO CHOP**, **÷8**, **÷16** chop onto 16 pads (pad 1 bottom-left). Keys: `1234 / QWER / ASDF / ZXCV`, Shift = soft hit.
- **BANK A** = your chops, **BANK B** = the drum kit on pads 1-6, **BANK C** = perform: pads 1-9 mute tracks
  (kick, snare, hat, open, perc, perc, chops, loop, keys; Shift = solo), pad 12 tape stop, pads 13-16 stutter.
- **16 LEVELS** spreads the selected pad over all 16 pads by tune, volume, filter or decay.
- **NOTE REPEAT**: hold a pad to retrigger it at 1/4 to 1/32 (triplets too), in time and with swing. **FULL LVL** locks hits to 100% velocity; **VAR** (MPC Note Variation slider) modulates tune/filter/decay/attack live while playing or repeating; **HOLD ERASE** (or hold **Backspace**) + a pad wipes its hits in real time while playing.

**PAD** (edits the last pad you hit)
- Tune (±24 st), volume, pan · attack (fade in), decay, release, fade out, **loop crossfade (XFADE)** · cutoff, resonance, filter envelope, LFO rate/amount.
- Mode: ONE-SHOT, GATE (plays while held), LOOP (seamless crossfaded loop while held). Choke groups 1-4 (or off), **LAYER** (Simultaneous Play to stack two pads on one hit), reverse,
  copy settings to all pads.

**STEMS**: split a selection into drums / bass / vocals / music, mute/solo, USE AS SAMPLE.
- **SPLIT SELECTION** (up to 20 s): fast signal-processing split, no download. Some bleed; vocals need a stereo mix.
- **AI SPLIT** (up to 60 s): much cleaner, using Meta's HTDemucs model. The first time it asks, then downloads the
  model once (98 MB from npmjs.com, about 170 MB in the browser's storage), checks it, and keeps it. It runs on your
  graphics card (WebGPU) when the browser allows, otherwise on the CPU, which is much slower. **REMOVE MODEL**
  frees the space. The model weights are for personal, non-commercial use.

**BEAT**
- Patterns **A-D**, each 1, 2, 4 or 8 bars. Click a pattern while playing and it switches at the end of the bar.
  **COPY TO** duplicates a pattern.
- 16-step grid with ghost notes, a CHOPS row, and a **swing column per track** (G = global).
- **STEP lanes** under the grid: pick **VELOCITY**, **CHANCE** (the step plays only sometimes; the same in an export),
  **ROLL** (2-4 fast hits in one step) or **NUDGE** (push a step early or late), pick a track, then drag across the
  steps to draw values. Double-click a step to reset it.
- **GROOVE FROM SAMPLE**: once the sample is in time (FIT TO BPM or MATCH BPM), FLIP reads where its hits land and
  moves the drums and chops the same way, so they sit in the sample's pocket. Tracks with their own swing keep it.
- Live recording: arm **REC** (with optional 1-bar **COUNT-IN**), press **PLAY**, play the pads. Hits are quantized (**REC Q**) and shown as dots. Hold **ERASE** (or **Backspace**) + any pad while playing to wipe just that pad’s hits in real time. **UNDO TAKE** removes the last pass, **ERASE REC** clears recorded hits.
- **SONG**: build a chain like A A B A, turn on SONG in the transport. Exports then render the whole song.
- Kits: Neo Soul, Boom Bap, Dilla Feel, House, or your own one-shots. Loop sample, fit/match BPM, mixer.

- **PERFORM** strip at the top: DJ filter (left = low-pass, right = high-pass), TAPE STOP and STUTTER 1/4-1/32
  (hold). Live only, exports stay clean. Stutters start on the next 16th so they land in time.
- **M / S** on every track (grid rows, loop, keys) to mute or solo. Mutes also apply to BEAT, DRUMS and RESAMPLE
  exports; TRACKS always exports everything.

**FX**: saturation (+bits), **LO-FI** (vinyl crackle, tape hiss, wow, flutter), synced tape delay, reverb,
and **SIDECHAIN** (the kick ducks the sample and/or keys, great for house). Choose which parts go through FX.

**KEYS**: detects key, tuning and chords of your sample and writes chords / melody / bass that fit; MIDI export.

**MIDI**
- **CONNECT MIDI** once (the browser asks for permission); it reconnects by itself after that.
- **MODE — PADS / CHROMATIC**: in **PADS** mode, controller notes C1-D#2 (36-51) play pads 1-16 (default of most pad controllers) and **LEARN PADS** maps your own layout. In **CHROMATIC** mode, play the selected pad pitched across any MIDI keyboard (C3 = original pitch) with pitch wheel support. Velocity on, or FULL for maximum every hit.
- **MIDI LEARN**: press it, click any knob, fader or button (they get a dashed outline), then move a knob or press
  a button on the controller. Mappings are listed with DEL buttons and are remembered.
- **CLOCK: EXTERNAL** follows your DAW's tempo and start/stop (send MIDI clock to a virtual port: IAC on Mac,
  loopMIDI on Windows).
- If CONNECT fails on YouTube, **OPEN MIDI BRIDGE** opens a small window that passes your controller through.
  Keep it open while you play.

**DISK**
- **CRATE**: your sample library across projects. Filter by tag (drums, bass, keys, vocal, fx, loop), ▶ to hear,
  **LOAD** as the sample, **→ DRUM ROW** to use it in the kit, drag it into a DAW, or DEL it.
- Projects: **SAVE** by name, **LOAD**, **DEL**, **NEW**. Your session **autosaves** and comes back when you reopen the panel.
- **EXPORT PROJECT FILE / IMPORT FILE** for backups or moving to another computer.
- **FORMAT**: choose **WAV 16-bit**, **WAV 24-bit**, **WAV 32-bit float**, **AIFF 24-bit**, **FLAC lossless**, or **OGG Opus** — applies to both exports and Drag-to-DAW chips.
- Exports: sample, chops (as they sound), stems, beat, **tracks** (every drum, chops, loop, keys and vinyl noise as
  separate stems that line up in any DAW), drums, **MIDI pack** (the beat as MIDI with chops on C1 and up and drums
  on General MIDI notes, plus all the audio files), keys audio, keys MIDI, drum kit, raw, and **RESAMPLE** (bounce the
  beat into a new sample).

Shortcuts (after clicking on the panel): pad keys above, Space play/stop, P preview, Esc stop, Ctrl+Z / Ctrl+Shift+Z.
Keyboard and screen readers: Tab moves through the controls; knobs are sliders (arrows, Page Up/Down, Home/End);
Enter plays a focused pad.

## Notes
- FLIP only starts listening in a tab after you open it there once (so unused YouTube tabs cost nothing).
  From then on, **LAST 15S** works in that tab.
- Capture runs on an AudioWorklet (falls back to the older ScriptProcessor if a page blocks it), heavy
  processing is time-sliced so videos keep playing smoothly, and undo / recent samples are capped by memory.
- The drum kits are synthesized inside the extension, so there's nothing to download and
  no licence problem. For real recorded drums, load a free pack with **+ Your sounds**.
- Some videos (films, some label music) are copy-protected and record as silence.
- Projects live in YouTube's site storage in this browser (youtube.com and music.youtube.com are separate).
  Clearing YouTube's site data removes them, so export a project file as a backup.
- Clear samples before you release music that uses them.

## Sharing it
The Chrome Web Store (and probably Edge's store) tends to reject extensions that record audio from YouTube, so the
safe way to share FLIP is a GitHub release: push a tag like `v1.7.0` (matching `version` in `static/manifest.json`)
and `.github/workflows/release.yml` builds it and attaches `flip-sampler-v1.7.0.zip`. People unzip it and use
**Load unpacked** on that folder. Don't put the AI model in a release: FLIP downloads it itself, on the user's click.

## Development
The code is TypeScript, bundled by esbuild into `dist/` (the folder you load in the browser).

- `npm install` once, then:
- `npm run build` builds `dist/`; `npm run watch` rebuilds on every save.
- `npm run typecheck` runs the TypeScript checker.
- `npm test` type-checks, builds, then runs the end-to-end tests (`tests/run.mjs`, about 250 checks) on a
  test page with a generated track and a simulated MIDI controller. Run `npx playwright install chromium`
  first, or use your own Chrome: `CHROME_PATH=/path/to/chrome npm test`. `ONLY=pads,midi npm test` runs some sections.
- `npm run test:extension` loads the built extension into Chrome and tests it on a fake youtube.com page
  with a strict, YouTube-like security policy: injection, the capture worklet, saved settings, the toolbar
  toggle, downloads, the MIDI bridge window, and the AI split end to end (consent, the checked model download
  served locally, a real split on the CPU, removal; the first run fetches the 98 MB package into `tests/.cache`,
  `SKIP_AI=1` skips it). It needs Chromium or Chrome for Testing (branded
  Chrome 137+ no longer loads extensions from the command line).
- `.github/workflows/test.yml` runs all of it on every push and pull request, and keeps the built `dist/` as a download.
- For a store upload, zip the contents of `dist/` only (see Sharing it).

## Files
- `static/`: copied into `dist/` as is: `manifest.json` (Manifest V3), icons, `midi.html` (the MIDI bridge window), `ai.html` (the hidden AI stem-split page)
- `src/content/`: the panel (one module per job, started from `main.ts`)
  - `config.ts`, `state.ts`, `types.ts`: constants, the shared state, shared types
  - `history.ts`: undo / redo
  - `engine.ts`, `capture.ts`: the audio graph, capturing the video, the 15 s buffer
  - `process.ts`, `voices.ts`: the processed sample, how pads and drums play
  - `sequencer.ts`, `live.ts`: patterns and song mode, playing pads, recording, performance FX
  - `kit.ts`, `custom-kit.ts`, `stems.ts`, `keys.ts`: drum kits, your own sounds, stems, the chord generator
  - `ai.ts`: the panel side of AI SPLIT; `groove.ts`: groove from the sample; `crate.ts`: the sample library
  - `export.ts`, `projects.ts`, `midi.ts`: exports, save / load / autosave, MIDI controllers
  - `ui/`: the panel's pages, knobs, grid, step lanes, drag-to-DAW, waveform, keyboard and window handling
- `src/lib/`: the parts that don't touch the panel
  - `dsp.ts`: time-stretch (WSOLA and the HQ phase vocoder), formants, onsets, resampling, auto-chop, WAV / ZIP / MIDI writers
  - `formats.ts`: multi-format audio encoding (WAV 16/24/32-bit float, AIFF 24-bit, FLAC lossless, OGG Opus)
  - `drums.ts`: the four synthesized kits and their grooves
  - `fx.ts`, `perf.ts`: the FX rack, and the performance FX (DJ filter, tape stop, stutter)
  - `keys.ts`: key / chord detection, the chord / melody / bass generator, synths
  - `stems.ts`: the stem splitter (STFT + harmonic / percussive + centre extraction)
  - `disk.ts`: project storage (IndexedDB)
  - `style.ts`: the panel's look
- `src/background.ts`: toolbar icon and Alt+Shift+S
- `src/capture-worklet.ts`: records the video's audio on the audio thread
- `src/midi-bridge.ts`: the MIDI bridge window's script
- `src/ai/`: the AI stem splitter's page: model download and checks, onnxruntime-web, and `demucs/` (vendored from
  demucs-js, MIT; see its LICENSE file)
- `build.mjs`: the build; `tests/`: the tests
