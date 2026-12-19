// FLIP Sampler — toolbar icon + keyboard shortcut toggle the panel on the current YouTube tab.
const YT = /^https:\/\/(www|m|music)\.youtube\.com\//;
const FILES = ['content.js']; // the bundle built from src/content/

async function toggle(tab?: chrome.tabs.Tab) {
  if (!tab || !tab.id) return;
  try {
    await chrome.tabs.sendMessage(tab.id, { type: 'crate-toggle' });
    return;
  } catch (e) {
    // No panel in this tab yet (e.g. the tab was open before the extension was installed).
  }
  if (tab.url && YT.test(tab.url)) {
    try {
      await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: FILES });
      await chrome.tabs.sendMessage(tab.id, { type: 'crate-toggle', forceOpen: true });
    } catch (e) {
      console.warn('FLIP: could not open the sampler on this tab', e);
    }
  } else {
    chrome.tabs.create({ url: 'https://www.youtube.com/' });
  }
}

chrome.action.onClicked.addListener(toggle);
chrome.commands.onCommand.addListener(async (cmd, tab) => {
  if (cmd !== 'toggle-panel') return;
  if (!tab) [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  toggle(tab);
});

// The panel asks for the MIDI bridge window when the YouTube page itself can't open MIDI.
chrome.runtime.onMessage.addListener((msg) => {
  if (msg && msg.type === 'crate-open-bridge') {
    const url = chrome.runtime.getURL('midi.html');
    chrome.tabs.query({ url }).then((existing) => {
      if (existing[0] && existing[0].windowId != null) chrome.windows.update(existing[0].windowId, { focused: true });
      else chrome.windows.create({ url, type: 'popup', width: 380, height: 320 });
    }).catch(() => chrome.windows.create({ url, type: 'popup', width: 380, height: 320 }));
  }
});

export {}; // a module of its own (esbuild bundles it as a plain script)
