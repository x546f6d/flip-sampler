// FLIP Sampler — MIDI bridge (extension page). Used when a YouTube page can't open MIDI itself:
// this page holds the MIDI connection and forwards every message to the FLIP panel in YouTube tabs.
const YT = ['https://www.youtube.com/*', 'https://m.youtube.com/*', 'https://music.youtube.com/*'];
const lcd = document.getElementById('lcd');
const led = document.getElementById('led');
let tabs: number[] = [];
let ledTimer: ReturnType<typeof setTimeout>;

async function refreshTabs() {
  try { tabs = (await chrome.tabs.query({ url: YT, active: true })).map((t) => t.id).filter((id): id is number => id != null); } catch (e) { tabs = []; }
}
setInterval(refreshTabs, 2000);
refreshTabs();

function forward(e: MIDIMessageEvent) {
  const st = e.data[0];
  if (st >= 0xf0 && st !== 0xf8 && st !== 0xfa && st !== 0xfb && st !== 0xfc) return;
  const msg = { type: 'crate-midi', d: Array.from(e.data), t: e.timeStamp };
  tabs.forEach((id) => chrome.tabs.sendMessage(id, msg).catch(() => {}));
  if (st === 0xf8) return;
  led.classList.add('on');
  clearTimeout(ledTimer);
  ledTimer = setTimeout(() => led.classList.remove('on'), 80);
}

function show(access: MIDIAccess) {
  const names = [...access.inputs.values()].map((i) => `● ${i.name}`);
  lcd.textContent = names.length ? `CONNECTED:\n${names.join('\n')}` : 'NO MIDI DEVICES FOUND.\nPLUG ONE IN, IT SHOWS UP HERE.';
}

document.getElementById('go').addEventListener('click', async () => {
  try {
    const access = await navigator.requestMIDIAccess();
    const hook = () => { access.inputs.forEach((inp) => (inp.onmidimessage = forward)); show(access); };
    access.onstatechange = hook;
    hook();
    document.getElementById('go').textContent = 'CONNECTED';
  } catch (e) {
    lcd.textContent = `MIDI NOT AVAILABLE:\n${e.message}`;
  }
});

export {}; // a module of its own (esbuild bundles it as a plain script)
