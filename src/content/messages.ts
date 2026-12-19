import { S } from './state';
import { bootReady } from './boot';
import { resumeAudio } from './engine';
import { onMidi } from './midi';
import { setView } from './ui/window';


export function initMessages() {

  // ---------------- extension messages (toolbar icon / shortcut)
  try {
    chrome.runtime.onMessage.addListener((msg, _s, reply) => {
      if (msg && msg.type === 'crate-midi') { onMidi(msg.d, msg.t, true); return undefined; }
      if (msg && msg.type === 'crate-toggle') {
        bootReady.then(() => {
          setView(msg.forceOpen || S.view !== 'open' ? 'open' : 'hidden');
          if (S.view === 'open') resumeAudio();
          reply({ ok: true, view: S.view });
        });
        return true;
      }
      return undefined;
    });
  } catch (e) { /* not in an extension context (test page) */ }
}
