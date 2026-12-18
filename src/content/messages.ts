import { S } from './state';
import { bootReady } from './boot';
import { resumeAudio } from './engine';
import { onMidi } from './midi';
import { setView } from './ui/window';


export function initMessages() {

  // ---------------- extension messages (toolbar icon / shortcut)
  try {
    chrome.runtime.onMessage.addListener((msg, _s, reply) => {
      if (msg && msg.type === 'crate-midi') { onMidi(msg.d, msg.t, true); return; }
      if (msg && msg.type === 'crate-toggle') {
        bootReady.then(() => {
          setView(S.view === 'open' ? 'hidden' : 'open');
          S.forcedView = S.view;
          if (S.view === 'open') resumeAudio();
          reply({ ok: true, view: S.view });
        });
        return true;
      }
    });
  } catch (e) { /* not in an extension context (test page) */ }
}
