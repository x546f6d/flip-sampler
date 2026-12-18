// FLIP Sampler — the floating hardware-style sampler that lives on YouTube pages.
// Entry point. Every module only declares things when it loads; the init functions below build the
// panel and wire it up, in this order (later steps use what earlier ones built).
//   config, state      constants, helpers, the one shared state object S
//   engine, capture    Web Audio graph, video capture, the 15 s buffer
//   process, voices    the processed sample, pad and drum voices
//   sequencer, live    patterns, song mode, pads you play, recording, performance FX
//   kit, stems, keys   drum kits, stem splitter, chord / melody generator
//   export, projects   WAV / ZIP / MIDI exports, save / load / autosave
//   midi               MIDI controllers, learn, clock
//   ui/*               the panel itself
import { initUiPanel } from './ui/panel';
import { initUiPads } from './ui/pads';
import { initUiKnobs } from './ui/knobs';
import { initUiGrid } from './ui/grid';
import { initUiStems } from './ui/stems';
import { initUiWave } from './ui/wave';
import { initUiUpdaters } from './ui/updaters';
import { initUiWire } from './ui/wire';
import { initMidi } from './midi';
import { initUiPerform } from './ui/perform';
import { initUiMode } from './ui/mode';
import { initUiWindow } from './ui/window';
import { initUiKeyboard } from './ui/keyboard';
import { initMessages } from './messages';
import { initUiDrag } from './ui/drag';
import { initUiLanes } from './ui/lanes';
import { initCrate } from './crate';
import { initAI } from './ai';
import { initBoot } from './boot';

if (!window.__crateSampler) {
  window.__crateSampler = true;
  initUiPanel();
  initUiPads();
  initUiKnobs();
  initUiGrid();
  initUiStems();
  initUiWave();
  initUiUpdaters();
  initUiWire();
  initMidi();
  initUiPerform();
  initUiMode();
  initUiWindow();
  initUiKeyboard();
  initUiDrag();
  initUiLanes();
  initCrate();
  initAI();
  initMessages();
  initBoot();
}
