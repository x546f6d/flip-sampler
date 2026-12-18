// FLIP as a real extension: loads dist/ into Chrome and opens a page served as
// https://www.youtube.com/watch (mapped to a local server) with a strict, YouTube-like CSP
// (Trusted Types + nonce-only scripts). Checks what the test page can't: the manifest, the content
// script injection, the worklet loading from the extension, chrome.storage, the toolbar message,
// the MIDI bridge window and downloads.
//   npm run build && npm run test:extension
// Needs a Chrome that still allows --load-extension (Chromium / Chrome for Testing; branded Chrome 137+ doesn't).
import { chromium } from 'playwright';
import https from 'node:https';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

function makeSelfSignedCert(cn) {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const derLen = (n) => (n < 128 ? Buffer.from([n]) : n < 256 ? Buffer.from([0x81, n]) : Buffer.from([0x82, n >> 8, n & 255]));
  const tlv = (tag, ...parts) => { const b = Buffer.concat(parts); return Buffer.concat([Buffer.from([tag]), derLen(b.length), b]); };
  const utc = (d) => tlv(0x17, Buffer.from(d.toISOString().replace(/[-:T]/g, '').slice(2, 14) + 'Z'));
  const alg = tlv(0x30, Buffer.from([0x06, 0x09, 0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x01, 0x0b]), Buffer.from([0x05, 0x00]));
  const name = tlv(0x30, tlv(0x31, tlv(0x30, Buffer.from([0x06, 0x03, 0x55, 0x04, 0x03]), tlv(0x0c, Buffer.from(cn)))));
  const now = Date.now();
  const tbs = tlv(0x30, tlv(0xa0, tlv(0x02, Buffer.from([0x02]))), tlv(0x02, Buffer.from([0x01])), alg, name,
    tlv(0x30, utc(new Date(now - 86400e3)), utc(new Date(now + 86400e3 * 365))), name,
    publicKey.export({ type: 'spki', format: 'der' }));
  const sig = crypto.sign('sha256', tbs, privateKey);
  const certDer = tlv(0x30, tbs, alg, tlv(0x03, Buffer.from([0x00]), sig));
  const cert = `-----BEGIN CERTIFICATE-----\n${certDer.toString('base64').match(/.{1,64}/g).join('\n')}\n-----END CERTIFICATE-----\n`;
  return { key: privateKey.export({ type: 'pkcs8', format: 'pem' }), cert };
}

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const dist = path.join(root, 'dist');
if (!fs.existsSync(path.join(dist, 'manifest.json'))) { console.error('Run npm run build first.'); process.exit(1); }
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'flip-ext-'));
// the AI model package, served as if from registry.npmjs.org (same file, so FLIP's checksum still has to match)
const MODEL_TGZ = path.join(here, '.cache', 'demucs-1.0.0.tgz');
if (!process.env.SKIP_AI && !fs.existsSync(MODEL_TGZ)) {
  fs.mkdirSync(path.dirname(MODEL_TGZ), { recursive: true });
  console.log('fetching the AI model package once (98 MB) into tests/.cache …');
  execFileSync(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['pack', 'demucs@1.0.0', '--pack-destination', path.dirname(MODEL_TGZ)], { stdio: 'ignore' });
}

// self-signed certificate for the fake youtube.com hosts
const creds = makeSelfSignedCert('www.youtube.com');
const CSP = "require-trusted-types-for 'script'; script-src 'nonce-flipnonce' 'strict-dynamic' 'unsafe-eval'; object-src 'none'; base-uri 'self'";
const server = https.createServer(creds, (req, res) => {
  const url = new URL(req.url, 'https://www.youtube.com');
  if (req.headers.host && req.headers.host.startsWith('registry.npmjs.org')) {
    if (url.pathname !== '/demucs/-/demucs-1.0.0.tgz' || !fs.existsSync(MODEL_TGZ)) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'content-type': 'application/octet-stream', 'content-length': fs.statSync(MODEL_TGZ).size, 'access-control-allow-origin': '*' });
    return fs.createReadStream(MODEL_TGZ).pipe(res);
  }
  const file = url.pathname === '/watch' ? path.join(here, 'youtube.html') : path.join(root, url.pathname);
  if (!file.startsWith(root) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); return res.end(); }
  const type = file.endsWith('.html') ? 'text/html' : file.endsWith('.js') ? 'text/javascript' : 'application/octet-stream';
  res.writeHead(200, { 'content-type': type, 'content-security-policy': CSP });
  fs.createReadStream(file).pipe(res);
});
await new Promise((r) => server.listen(0, r));
const PORT = server.address().port;

let failed = 0, passed = 0;
const check = (name, ok, detail = '') => { ok ? passed++ : failed++; console.log(`  ${ok ? '✓' : '✗'} ${name}${detail !== '' ? `  (${detail})` : ''}`); };

const ctx = await chromium.launchPersistentContext(path.join(tmp, 'profile'), {
  headless: true,
  // Playwright's own Chromium needs the 'chromium' channel (new headless) for extensions
  ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chromium' }),
  acceptDownloads: true,
  viewport: { width: 1280, height: 1000 },
  args: [
    `--disable-extensions-except=${dist}`, `--load-extension=${dist}`,
    `--host-resolver-rules=MAP www.youtube.com 127.0.0.1:${PORT}, MAP music.youtube.com 127.0.0.1:${PORT}, MAP registry.npmjs.org 127.0.0.1:${PORT}`, '--ignore-certificate-errors', '--no-proxy-server', // the page is local: never go out to the network
    '--autoplay-policy=no-user-gesture-required', '--no-sandbox',
  ],
});
const logs = [];
const errors = [];
const watch = (p) => {
  p.on('console', (m) => { const t = m.text(); if (/FLIP|Trusted|Content Security|Refused/i.test(t)) logs.push(`${m.type()}: ${t}`); if (m.type() === 'error' && !/favicon|404/.test(t)) errors.push(t); });
  p.on('pageerror', (e) => errors.push(e.message));
};
const page = ctx.pages()[0] || (await ctx.newPage());
watch(page);
const root$ = (fn, arg) => page.evaluate(([f, a]) => { const h = document.querySelector('#crate-sampler-host'); return h && new Function('r', 'a', `return (${f})(r, a)`)(h.shadowRoot, a); }, [fn.toString(), arg]);
const H = page.locator('#crate-sampler-host');
const wait = (ms) => page.waitForTimeout(ms);

// AI stem split: consent, one-time model download (checked), a split on the CPU, reuse, removal
async function aiTest() {
  console.log('\nAI STEMS');
  const lcd = () => root$((r) => r.querySelector('.lcd-msg').textContent);
  await H.locator('.modes button[data-tab=sample]').click();
  await H.locator('.grab').click();
  await wait(1500);
  await H.locator('.modes button[data-tab=stems]').click();
  await page.waitForFunction(() => /NOT DOWNLOADED|READY/.test(document.querySelector('#crate-sampler-host').shadowRoot.querySelector('.ai-status').textContent), null, { timeout: 20000 });
  check('AI helper page starts inside the panel', /NOT DOWNLOADED/.test(await root$((r) => r.querySelector('.ai-status').textContent)));
  await H.locator('.ai-split').click();
  check('asks before the one-time download, with the license note', await root$((r) => !r.querySelector('.ai-consent').hidden && /NON-COMMERCIAL/.test(r.querySelector('.ai-consent').textContent)));
  const t0 = Date.now();
  await H.locator('.ai-get').click();
  await page.waitForFunction(() => { const r = document.querySelector('#crate-sampler-host').shadowRoot; return /^AI STEMS OF/.test(r.querySelector('.stem-of').textContent) || /FAILED/.test(r.querySelector('.lcd-msg').textContent); }, null, { timeout: 600000 });
  const okSplit = /^AI STEMS OF/.test(await root$((r) => r.querySelector('.stem-of').textContent));
  check('downloads + checks the model, then splits (CPU in this test)', okSplit, `${Math.round((Date.now() - t0) / 1000)} s, ${await lcd()}`);
  if (!okSplit) return;
  await H.locator('.modes button[data-tab=stems]').click();
  const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 60000 }), H.locator('.stem-exp').click()]);
  const zf = path.join(tmp, 'ai-stems.zip');
  await dl.saveAs(zf);
  const { readZip } = await import('./helpers.mjs');
  const z = readZip(fs.readFileSync(zf));
  const ch = (name) => { const b = z[Object.keys(z).find((k) => k.endsWith(`_${name}.wav`))]; const n = b.readUInt32LE(40) / 4, sr = b.readUInt32LE(24); const d = new Float32Array(n); for (let i = 0; i < n; i++) d[i] = (b.readInt16LE(44 + i * 4) + b.readInt16LE(46 + i * 4)) / 65536; return { d, sr }; };
  // the test track: kick / snare on every beat at 90 BPM, chords held in between
  const hits = (name) => {
    const { d, sr } = ch(name), beat = 60 / 90;
    let on = 0, off = 0;
    const rms = (a, b) => { let e = 0; for (let i = Math.max(0, a); i < Math.min(d.length, b); i++) e += d[i] * d[i]; return e / Math.max(1, b - a); };
    // grab starts at an unknown point in the track: find the beat phase where this stem is loudest
    let best = 0, bp = 0;
    for (let p = 0; p < beat; p += 0.005) { let e = 0; for (let t = p; t < d.length / sr; t += beat) e += rms(Math.round(t * sr), Math.round((t + 0.06) * sr)); if (e > best) { best = e; bp = p; } }
    for (let t = bp; t < d.length / sr - beat; t += beat) { on += rms(Math.round(t * sr), Math.round((t + 0.06) * sr)); off += rms(Math.round((t + 0.25) * sr), Math.round((t + 0.55) * sr)); }
    return on / (off + 1e-12);
  };
  const dr = hits('drums'), mu = hits('music');
  check('AI drums stem is the drums (hits stand out), music stem isn’t', dr > 8 && mu < dr / 4, `drums ${dr.toFixed(1)}× · music ${mu.toFixed(1)}×`);
  const t1 = Date.now();
  await H.locator('.ai-split').click();
  await wait(500);
  check('the second AI split needs no download', await root$((r) => r.querySelector('.ai-consent').hidden));
  await page.waitForFunction(() => !document.querySelector('#crate-sampler-host').shadowRoot.querySelector('.split').disabled, null, { timeout: 600000 });
  check('…and runs again from the stored model', /AI split done/i.test(await lcd()), `${Math.round((Date.now() - t1) / 1000)} s`);
  await H.locator('.ai-forget').click(); await H.locator('.ai-forget').click();
  await page.waitForFunction(() => /NOT DOWNLOADED/.test(document.querySelector('#crate-sampler-host').shadowRoot.querySelector('.ai-status').textContent), null, { timeout: 20000 });
  check('REMOVE MODEL frees the storage', true);
}

try {
  console.log('\nEXTENSION');
  let [sw] = ctx.serviceWorkers();
  if (!sw) sw = await ctx.waitForEvent('serviceworker', { timeout: 10000 });
  check('extension loads (service worker running)', !!sw, sw && sw.url().split('/').pop());

  await page.goto('https://www.youtube.com/watch?v=test');
  await page.waitForFunction(() => window.__fixtureReady, null, { timeout: 15000 });
  await page.waitForSelector('#crate-sampler-host', { state: 'attached', timeout: 10000 });
  check('content script injected on youtube.com', true);
  check('panel builds under Trusted Types + strict CSP', !!(await root$((r) => r.querySelector('.pill') && r.querySelector('.panel'))));
  await page.evaluate(() => document.querySelector('video').play());
  await wait(500);
  await H.locator('.pill').click();
  await wait(4000);
  const fallback = logs.find((l) => /ScriptProcessor/.test(l));
  check('capture worklet loads from the extension', !fallback, fallback || 'AudioWorklet');
  await H.locator('.grab').click();
  await wait(1500);
  const info = await root$((r) => [r.querySelector('.lcd-empty').hidden, r.querySelector('.sel-info').textContent]);
  check('LAST 15S grabs audio from the video', info[0] && /\d/.test(info[1]), info[1]);

  await H.locator('.pro-btn').click();
  await wait(2500); // autosave waits 1.5 s after the last change
  await page.reload();
  await page.waitForFunction(() => window.__fixtureReady, null, { timeout: 15000 });
  await page.waitForSelector('#crate-sampler-host', { state: 'attached' });
  await wait(800);
  const reopened = await root$((r) => [!r.querySelector('.panel').hidden, r.querySelector('.panel').classList.contains('simple')]);
  check('open panel + PRO are remembered after reload (chrome.storage)', reopened[0] && !reopened[1], JSON.stringify(reopened));
  await wait(2500);
  const restored = await root$((r) => r.querySelector('.lcd-empty').hidden);
  check('last session comes back after reload (IndexedDB)', restored);

  // toolbar icon / Alt+Shift+S send this message
  const toggle = () => sw.evaluate(async () => { const [t] = await chrome.tabs.query({ url: 'https://www.youtube.com/*' }); await chrome.tabs.sendMessage(t.id, { type: 'crate-toggle' }); });
  await toggle(); await wait(300);
  const hidden = await root$((r) => r.querySelector('.panel').hidden && r.querySelector('.pill').hidden);
  await toggle(); await wait(300);
  const shown = await root$((r) => !r.querySelector('.panel').hidden);
  check('toolbar icon hides and shows FLIP', hidden && shown);

  await H.locator('.modes button[data-tab=disk]').click();
  const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 30000 }), H.locator('[data-exp=sample]').click()]);
  const file = path.join(tmp, dl.suggestedFilename());
  await dl.saveAs(file);
  check('export downloads a WAV', fs.readFileSync(file).subarray(0, 4).toString() === 'RIFF', dl.suggestedFilename());

  await H.locator('.modes button[data-tab=midi]').click();
  const [popup] = await Promise.all([ctx.waitForEvent('page', { timeout: 10000 }), H.locator('.midi-bridge').click()]);
  watch(popup);
  await popup.waitForLoadState();
  check('OPEN MIDI BRIDGE opens the bridge window', /midi\.html$/.test(popup.url()) && (await popup.locator('h1').textContent()).includes('MIDI BRIDGE'));
  await popup.close();

  // YouTube SPA navigation: video swap + yt-navigate-finish
  await H.locator('.modes button[data-tab=sample]').click();
  await page.evaluate(async () => {
    document.querySelector('h1.title').textContent = 'Next Track';
    const v = document.querySelector('video');
    const src = v.src; v.src = ''; v.src = src;
    await v.play();
    window.dispatchEvent(new Event('yt-navigate-finish'));
  });
  await wait(2500);
  await H.locator('.grab').click();
  await wait(1200);
  const spa = await root$((r) => ({
    msg: r.querySelector('.lcd-msg').textContent,
    info: r.querySelector('.sel-info').textContent,
    recent: [...r.querySelectorAll('.recent option')].map((o) => o.textContent),
  }));
  check('YouTube SPA navigation (yt-navigate-finish) keeps capturing', !/SILENT|PLAY A VIDEO/i.test(spa.msg) && spa.recent.some((t) => /Next Track/.test(t)), `${spa.recent[1] || ''} | ${spa.info}`);

  // music.youtube.com injection under strict CSP
  const mp = await ctx.newPage();
  watch(mp);
  await mp.goto('https://music.youtube.com/watch?v=test');
  await mp.waitForSelector('#crate-sampler-host', { state: 'attached', timeout: 10000 });
  const mOk = await mp.evaluate(() => { const r = document.querySelector('#crate-sampler-host')?.shadowRoot; return !!(r && r.querySelector('.pill') && r.querySelector('.panel')); });
  check('content script injects on music.youtube.com', mOk);
  await mp.close();

  if (!process.env.SKIP_AI) await aiTest();
  check('no errors, CSP or Trusted Types violations', errors.length === 0, errors.slice(0, 3).join(' | '));
} catch (e) {
  failed++;
  console.log('  ✗ crashed: ' + e.message.split('\n')[0]);
}
if (logs.length) console.log('  log: ' + logs.slice(0, 6).join('\n       '));
await ctx.close().catch(() => {});
server.close();
fs.rmSync(tmp, { recursive: true, force: true });
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
