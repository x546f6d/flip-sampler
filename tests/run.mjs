// FLIP end-to-end tests: every page and control, on a test page in headless Chrome.
//   npm install && npx playwright install chromium && npm test
// Use your own Chrome instead of Playwright's:  CHROME_PATH=/path/to/chrome npm test
// Run only some sections:                        ONLY=pads,midi npm test
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { serve } from './serve.mjs';
import { readZip, wavInfo, midiInfo, midiNotes, firstOnset, selectorsUsedOnce } from './helpers.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const out = path.join(here, 'output');
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });
const ONLY = (process.env.ONLY || '').split(',').filter(Boolean);

let failed = 0, passed = 0;
const failures = [];
function check(name, ok, detail = '') {
  if (ok) passed++; else { failed++; failures.push(name); }
  console.log(`  ${ok ? '✓' : '✗'} ${name}${detail !== '' ? `  (${detail})` : ''}`);
}
const near = (a, b, tol) => Math.abs(a - b) <= tol;

const server = await serve(0);
const PORT = server.address().port;
const browser = await chromium.launch({
  headless: true,
  executablePath: process.env.CHROME_PATH || undefined,
  args: ['--autoplay-policy=no-user-gesture-required', '--no-sandbox'],
});
const ctx = await browser.newContext({ viewport: { width: 1280, height: 1000 }, acceptDownloads: true });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(`${e.message} @ ${(e.stack || '').split('\n')[1] || ''}`));
page.on('console', (m) => { if (m.type() === 'error' && !/404|favicon/.test(m.text())) errors.push('console: ' + m.text()); });

// ---------- helpers
const H = page.locator('#crate-sampler-host');
const S = (fn, arg) => page.evaluate(fn, arg);
const st = (expr) => page.evaluate(`(() => { const S = window.__crate; return (${expr}); })()`);
const root$ = (fn, arg) => page.evaluate(([f, a]) => new Function('r', 'a', `return (${f})(r, a)`)(document.querySelector('#crate-sampler-host').shadowRoot, a), [fn.toString(), arg]);
const tab = async (t) => { await H.locator(`.modes button[data-tab=${t}]`).click(); await page.waitForTimeout(150); };
const click = (sel) => H.locator(sel).first().click();
const wait = (ms) => page.waitForTimeout(ms);
const midi = (b, ts) => page.evaluate(([b, ts]) => window.__midiSend(b, ts), [b, ts ?? null]);
const toWave = () => root$((r) => { r.querySelectorAll('*').forEach((e) => { if (e.scrollTop) e.scrollTop = 0; }); });
const focusPanel = () => H.locator('.panel').click({ position: { x: 330, y: 22 } });
const until = (expr, ms = 15000) => page.waitForFunction(`(() => { const S = window.__crate; return (${expr}); })()`, null, { timeout: ms });
const setRange = (cls, v) => root$((r, a) => { const el = r.querySelector('.' + a[0]); el.value = a[1]; el.dispatchEvent(new Event('input')); }, [cls, v]);
const processed = async () => { await wait(250); await until('S.procBuf && !S.busy'); };
async function download(exp, name) {
  const btn = H.locator(`[data-exp=${exp}]`);
  const back = (await btn.isVisible()) ? null : await st('S.tab');
  if (back) await tab('disk');
  const [d] = await Promise.all([page.waitForEvent('download', { timeout: 120000 }), btn.click()]);
  if (back) await tab(back);
  const file = path.join(out, name || d.suggestedFilename());
  await d.saveAs(file);
  return file;
}
async function downloadVia(sel, name) {
  const [d] = await Promise.all([page.waitForEvent('download', { timeout: 120000 }), H.locator(sel).first().click()]);
  const file = path.join(out, name || d.suggestedFilename());
  await d.saveAs(file);
  return file;
}
async function longTasks(fn) {
  await S(() => { window.__lt = []; window.__lto = new PerformanceObserver((l) => l.getEntries().forEach((e) => window.__lt.push(e.duration))); window.__lto.observe({ type: 'longtask' }); });
  await fn();
  return S(() => { window.__lto.disconnect(); return Math.round(Math.max(0, ...window.__lt)); });
}
async function section(name, fn) {
  if (ONLY.length && !ONLY.includes(name)) return;
  console.log(`\n${name.toUpperCase()}`);
  try { await fn(); } catch (e) { failed++; failures.push(`${name}: crashed`); console.log(`  ✗ section crashed: ${e.message.split('\n')[0]}`); }
}

// ============================================================ the tests
await page.goto(`http://localhost:${PORT}/tests/fixture.html`);
await S(() => new Promise((r) => { const q = indexedDB.deleteDatabase('crate-sampler'); q.onsuccess = q.onerror = q.onblocked = () => r(); }));
await page.reload();
await page.waitForFunction(() => window.__fixtureReady && window.__crate);
if (ONLY.length && !ONLY.includes('boot')) {
  await click('.pill');
  await wait(250);
  await click('.pro-btn');
  await until("S.recorderType !== ''");
  if (!ONLY.includes('capture')) {
    await S(() => {
      const sr = window.__crate.sr || 48000, n = sr * 4;
      const L = new Float32Array(n), R = new Float32Array(n);
      for (let i = 0; i < n; i++) {
        const env = Math.exp(-((i % Math.round(sr / 2)) / sr) * 14);
        L[i] = Math.sin((2 * Math.PI * 220 * i) / sr) * 0.4 * env;
        R[i] = Math.sin((2 * Math.PI * 330 * i) / sr) * 0.4 * env;
      }
      window.__flip.loadSample([L, R], 'FLIP test track', { quiet: true });
    });
    await processed();
    await click('.chop-8');
    await processed();
  }
}

await section('boot', async () => {
  await S(() => document.querySelector('video').play());
  await wait(1200);
  check('no audio engine in a tab where FLIP was never opened', await st('S.ctx === null'));
  check('closed panel shows only the small FLIP button', await root$((r) => !r.querySelector('.pill').hidden && r.querySelector('.panel').hidden));
  await click('.pill');
  await wait(300);
  const modes = () => root$((r) => [...r.querySelectorAll('.modes button')].filter((b) => b.offsetParent).map((b) => b.dataset.tab).join(','));
  check('opens in simple mode: sample, beat, disk', (await modes()) === 'sample,beat,disk');
  check('simple mode hides pro controls', await root$((r) => !r.querySelector('.t-song').offsetParent && !r.querySelector('.rate').offsetParent && !r.querySelector('.perform').offsetParent && !r.querySelector('.patb').offsetParent && !!r.querySelector('.t-rec').offsetParent && !!r.querySelector('.t-click').offsetParent && !!r.querySelector('.t-crate').offsetParent && !!r.querySelector('.clr-rec').offsetParent && !!r.querySelector('.pad-rec').offsetParent && !!r.querySelector('.sreset').offsetParent));
  await click('.pro-btn');
  check('PRO shows all 8 modes', (await modes()).split(',').length === 8);
  check('audio engine started when opened', await st('!!S.ctx'));
  await until("S.recorderType !== ''");
  check('capture runs on the AudioWorklet', (await st('S.recorderType')) === 'worklet');
});

await section('dom', async () => {
  const used = selectorsUsedOnce(root);
  const counts = await root$((r, list) => list.map((c) => [c, r.querySelectorAll('.' + c).length]), used);
  const bad = counts.filter(([, n]) => n !== 1);
  check(`every single-element selector matches exactly one element (${used.length} checked)`, bad.length === 0, bad.map(([c, n]) => `.${c}×${n}`).join(' '));
});

await section('capture', async () => {
  await wait(2500); // let the 15 s buffer fill a little
  await click('.grab');
  await until('S.src && S.procBuf');
  const g = await st('S.src[0].length / S.sr');
  check('LAST 15S grabs what just played', g > 1.5 && g < 6, `${g.toFixed(2)}s`);
  await click('.capture');
  await wait(4200);
  await click('.capture');
  await processed();
  const c = await st('S.src[0].length / S.sr');
  check('CAPTURE records about 4 seconds', c > 3.2 && c < 4.8, `${c.toFixed(2)}s`);
  const gap = await st('(() => { const d = S.src[0]; let run = 0, w = 0; for (let i = 0; i < d.length; i++) { if (d[i] === 0) { run++; w = Math.max(w, run); } else run = 0; } return w; })()');
  check('no dropouts in the capture', gap < 64, `longest digital silence ${gap} samples`);
  check('recent samples list has both', (await st('S.recent.length')) === 2);
  check('capture stopped the video', await S(() => document.querySelector('video').paused));
  await S(() => document.querySelector('video').play());

  // YouTube loads the next video into the same element, and sometimes swaps the element itself
  const grabLen = async () => { await click('.grab'); await wait(400); return st('S.src[0].length / S.sr'); };
  await S(() => { const v = document.querySelector('video'); const src = v.src; v.src = ''; v.src = src; return v.play(); });
  await wait(3500);
  const n1 = await st('S.recent.length');
  const g1 = await grabLen();
  check('still captures after the next video loads', (await st('S.recent.length')) === n1 + 1 && g1 > 1.5, `${g1.toFixed(2)}s`);
  await S(() => { const old = document.querySelector('video'); const v = old.cloneNode(); v.src = old.src; old.pause(); old.remove(); document.body.insertBefore(v, document.body.children[1]); return v.play(); });
  await wait(4500);
  const g2 = await grabLen();
  const endRms = await st('(() => { const d = S.src[0]; let e = 0; const n = Math.round(S.sr); for (let i = d.length - n; i < d.length; i++) e += d[i] * d[i]; return Math.sqrt(e / n); })()');
  check('still captures after YouTube swaps the video element', (await st('S.video === document.querySelector("video")')) && g2 > 1.5 && endRms > 0.01, `last second rms ${endRms.toFixed(3)}`);
  await processed();
});

await section('editing', async () => {
  await toWave();
  const wv = await H.locator('.wave').boundingBox();
  const len0 = await st('S.src[0].length');
  await page.mouse.move(wv.x + wv.width * 0.2, wv.y + wv.height / 2);
  await page.mouse.down(); await page.mouse.move(wv.x + wv.width * 0.6, wv.y + wv.height / 2, { steps: 8 }); await page.mouse.up();
  await processed();
  const sel = await st('S.sel');
  check('dragging selects a part', near(sel[0], 0.2, 0.02) && near(sel[1], 0.6, 0.02), sel.map((v) => v.toFixed(3)).join('–'));
  check('processed sample = selection length', near(await st('S.procBuf.length / (S.src[0].length * (S.sel[1] - S.sel[0]))'), 1, 0.01));
  await click('.crop');
  await processed();
  const len1 = await st('S.src[0].length');
  check('CROP keeps only the selection', near(len1 / len0, 0.4, 0.02) && (await st('S.sel[0] === 0 && S.sel[1] === 1')));
  await click('.undo');
  await processed();
  check('UNDO brings the full sample back', (await st('S.src[0].length')) === len0);
  await click('.crop');
  await processed();

  // vinyl: pitch +12 = double speed
  await setRange('pitch', 12);
  await processed();
  check('VINYL: +12 st plays twice as fast', near(await st('S.procBuf.duration / (S.src[0].length / S.sr)'), 0.5, 0.01) && (await st('S.speed')) === 200);
  await root$((r) => r.querySelector('.pitch').dispatchEvent(new MouseEvent('dblclick', { bubbles: true })));
  await processed();
  check('double-click resets a fader', (await st('S.pitch === 0 && S.speed === 100')));
  await click('.vinyl');
  await setRange('pitch', -3);
  await processed();
  check('VINYL off: −3 st keeps the length', near(await st('S.procBuf.duration / (S.src[0].length / S.sr)'), 1, 0.01));
  const stretchFreeze = await longTasks(async () => { await setRange('speed', 80); await processed(); });
  check('VINYL off: speed 80% makes it 1.25× longer', near(await st('S.procBuf.duration / (S.src[0].length / S.sr)'), 1.25, 0.015));
  check('time-stretching never freezes the page', stretchFreeze < 200, `longest task ${stretchFreeze} ms`);
  await setRange('speed', 100); await setRange('pitch', 0); await click('.vinyl');
  await processed();

  // filter, reverse, crunch
  const rmsHi = 'Math.sqrt(S.procBuf.getChannelData(0).reduce((a, v, i, d) => a + (i ? (v - d[i - 1]) ** 2 : 0), 0) / S.procBuf.length)';
  const hi0 = await st(rmsHi);
  await setRange('filter', 25);
  await processed();
  check('FILTER takes the highs off', (await st(rmsHi)) < hi0 * 0.4);
  await setRange('filter', 100);
  await click('.rev');
  await processed();
  const revOk = await st('(() => { const p = S.procBuf.getChannelData(0), s = S.src[0], n = p.length; let a = 0, b = 0, c = 0; for (let i = 1000; i < n - 1000; i += 7) { const x = p[i], y = s[n - 1 - i]; a += x * y; b += x * x; c += y * y; } return a / Math.sqrt(b * c); })()');
  check('REVERSE flips the sample', revOk > 0.95, revOk.toFixed(3));
  await click('.rev');
  await click('.vintage'); await click('.vintage');
  await processed();
  check('VINTAGE preset sets 26K / 12-bit', (await st('Math.round(4000 * Math.pow(11, S.rate / 99))')) > 25500 && (await st('S.bits')) === 12, `rate ${await st('S.rate')}, bits ${await st('S.bits')}`);
  const held = await st('(() => { const d = S.procBuf.getChannelData(0); let same = 0; for (let i = 1000; i < 20000; i++) if (d[i] === d[i - 1]) same++; return same / 19000; })()');
  check('crunch holds samples (lower sample rate)', held > 0.3, `${Math.round(held * 100)}% repeated`);
  await click('.vintage'); await click('.vintage');
  await processed();
  check('VINTAGE cycles back to OFF', (await st('S.rate === 100 && S.bits === 16')));

  // fit / match BPM
  await tab('beat');
  await click('.fit');
  await processed();
  const fit = await st('S.procBuf.duration / (S.loopBars * 240 / S.bpm)');
  check('FIT TO BPM: sample fills whole bars', near(fit, 1, 0.015) && (await st('S.loopSample')), `ratio ${fit.toFixed(4)}`);
  await setRange('speed', 100); await processed();
  await click('.match');
  const m = await st('S.procBuf.duration * S.bpm / 240 / S.loopBars');
  check('MATCH BPM: tempo fits the sample', near(m, 1, 0.01), `ratio ${m.toFixed(4)}`);
  await tab('sample');

  // zoom / overview
  await toWave();
  const wb = await H.locator('.wave').boundingBox();
  await page.mouse.move(wb.x + wb.width * 0.5, wb.y + 30);
  await page.mouse.wheel(0, -500);
  await wait(300);
  const zw = await st('S.wview[1] - S.wview[0]');
  check('mouse wheel zooms in', zw < 0.5, `view ${zw.toFixed(3)}`);
  await page.keyboard.down('Shift'); await page.mouse.wheel(0, 300); await wait(300); await page.keyboard.up('Shift');
  check('Shift+wheel scrolls', (await st('S.wview[0]')) > 0);
  const ov = await H.locator('.overview').boundingBox();
  await page.mouse.click(ov.x + ov.width * 0.9, ov.y + ov.height / 2);
  await wait(100);
  check('clicking the overview jumps there', (await st('(S.wview[0] + S.wview[1]) / 2')) > 0.7);
  await click('.z-fit');
  check('FIT shows everything', (await st('S.wview[0] === 0 && S.wview[1] === 1')));
  await click('.z-in');
  check('+ zooms in', (await st('S.wview[1] - S.wview[0]')) === 0.5);
  await click('.z-fit');

  // chops
  await click('.chop-16');
  check('÷16 makes 16 pads', (await st('S.markers.length')) === 15);
  // every cut sits on a zero crossing, or on the quietest sample within 5 ms when there is none (deep bass)
  const badCuts = await st(`(() => { const L = S.src[0], R = S.src[1], w = Math.round(0.005 * S.sr); const v = (i) => L[i] + R[i];
    return S.markers.filter((m) => { const i = Math.round((S.sel[0] + m * (S.sel[1] - S.sel[0])) * L.length);
      if (Math.sign(v(i - 1)) !== Math.sign(v(i + 1)) || Math.sign(v(i)) !== Math.sign(v(i + 1))) return false;
      let q = Infinity; for (let k = i - w; k < i + w; k++) q = Math.min(q, Math.abs(v(k)));
      return Math.min(Math.abs(v(i - 1)), Math.abs(v(i)), Math.abs(v(i + 1))) > q * 1.01 + 1e-6; }).length; })()`);
  check('SNAP puts every cut on a zero crossing or the quietest point', badCuts === 0, `${badCuts} of ${await st('S.markers.length')} off`);
  await click('.chop-clr');
  await toWave();
  const wc = await H.locator('.wave').boundingBox();
  await page.mouse.dblclick(wc.x + wc.width * 0.5, wc.y + 40);
  check('double-click adds a chop', (await st('S.markers.length')) === 1);
  await page.mouse.click(wc.x + wc.width * 0.5, wc.y + 40, { button: 'right' });
  check('right-click removes it', (await st('S.markers.length')) === 0);
  await click('.chop-hit');
  check('AUTO CHOP finds hits', (await st('S.markers.length')) >= 3, `${await st('S.markers.length') + 1} chops`);
  await click('.chop-8');
  await processed();
});

await section('pads', async () => {
  await focusPanel();
  await page.keyboard.down('z'); await wait(60);
  check('key Z plays pad 1', await st("S.held.has('kKeyZ')"));
  await page.keyboard.up('z');
  check('releasing Z lets go', !(await st("S.held.has('kKeyZ')")));
  await page.keyboard.press('f');
  check('key F plays pad 8 and selects it for editing', (await st('S.editPad')) === 7);
  await H.locator('.main-pads .pad').nth(12).dispatchEvent('pointerdown');
  check('mouse on bottom-left pad = pad 1', (await st('S.editPad')) === 0);
  await H.locator('.main-pads .pad').nth(12).dispatchEvent('pointerup');
  check('keys never reach YouTube while FLIP is in use', !(await S(() => window.__pageKeys.includes('z') || window.__pageKeys.includes('f'))));
  await S(() => { window.__pageKeys = []; });
  await page.keyboard.press('k');
  check('keys FLIP doesn’t use still reach YouTube', await S(() => window.__pageKeys.includes('k')));
  await page.mouse.click(40, 900); // click the page outside FLIP
  await S(() => { window.__pageKeys = []; });
  await page.keyboard.press('z');
  check('after clicking outside, Z goes to YouTube again', await S(() => window.__pageKeys.includes('z')));

  // pad parameters
  await tab('pad');
  const len = (i) => root$((r, i) => r.querySelectorAll('.main-pads .pad')[[12, 13, 14, 15, 8, 9, 10, 11, 4, 5, 6, 7, 0, 1, 2, 3][i]].querySelector('small').textContent, i);
  const l0 = parseFloat(await len(0));
  await S(() => { window.__crate.padParams[0].tune = 12; });
  await root$((r) => r.querySelectorAll('.edit-pads .pad')[12].dispatchEvent(new PointerEvent('pointerdown'))); // pad 1
  await tab('sample'); await tab('pad');
  const tunedBefore = await st('S.editPad === 0 && S.padParams[0].tune === 12');
  await H.locator('.knobs[data-grp=lvl] .knob').first().locator('.cap').dblclick();
  check('TUNE knob double-click resets to 0', tunedBefore && (await st('S.padParams[S.editPad].tune')) === 0);
  await S(() => { const S = window.__crate; S.editPad = 0; S.padParams[0].tune = 12; });
  await click('.prev'); await click('.prev'); // re-render pad page
  const l12 = parseFloat(await len(0));
  check('+12 st halves the pad’s length', near(l12 / l0, 0.5, 0.05), `${l0}s → ${l12}s`);
  await S(() => { window.__crate.padParams[0].tune = 0; });
  // knob drag
  const cap = H.locator('.knobs[data-grp=flt] .knob').first().locator('.cap');
  const cb = await cap.boundingBox();
  await page.mouse.move(cb.x + 19, cb.y + 19); await page.mouse.down(); await page.mouse.move(cb.x + 19, cb.y + 79, { steps: 6 }); await page.mouse.up();
  check('dragging the CUTOFF knob down lowers it', (await st('S.padParams[S.editPad].cutoff')) < 100);
  await click('.preset');
  check('RESET puts the pad back to default', (await st('S.padParams[S.editPad].cutoff')) === 100);
  // modes
  await focusPanel();
  await H.locator('.pm[data-mode=gate]').click();
  await page.keyboard.down('z'); await wait(100);
  await S(() => { window.__v = window.__crate.held.get('kKeyZ').voice; });
  await page.keyboard.up('z'); await wait(20);
  check('GATE: letting go stops the pad', await S(() => window.__v.done === true));
  await H.locator('.pm[data-mode=loop]').click();
  const chop = await st('(S.markers[0]) * S.procBuf.duration');
  await page.keyboard.down('z'); await wait(Math.round(chop * 1500 + 200));
  const looping = await S(() => !window.__crate.held.get('kKeyZ').voice.done);
  await page.keyboard.up('z');
  check('LOOP: keeps playing past the chop end while held', looping);
  await H.locator('.pm[data-mode=oneshot]').click();
  // choke
  await page.keyboard.down('z'); await wait(30);
  await S(() => { window.__v1 = window.__crate.held.get('kKeyZ').voice; });
  await page.keyboard.down('x'); await wait(30);
  check('CHOKE 1: pad 2 cuts pad 1 off', await S(() => window.__v1.done === true));
  await page.keyboard.up('x'); await page.keyboard.up('z');
  await S(() => { window.__crate.padParams[0].choke = 0; window.__crate.padParams[1].choke = 0; });
  await page.keyboard.down('z'); await wait(30);
  await S(() => { window.__v1 = window.__crate.held.get('kKeyZ').voice; });
  await page.keyboard.down('x'); await wait(30);
  check('CHOKE OFF: both pads ring together', await S(() => window.__v1.done !== true));
  await page.keyboard.up('x'); await page.keyboard.up('z');
  await S(() => { window.__crate.padParams.forEach((p) => (p.choke = 1)); });
  // copy to all
  await S(() => { window.__crate.editPad = 2; window.__crate.padParams[2].reso = 40; });
  await click('.pcopy');
  check('COPY TO ALL copies the pad settings', (await st('S.padParams.every((p) => p.reso === 40)')));
  await S(() => { window.__crate.padParams.forEach((p) => (p.reso = 0)); });

  // 16 levels / bank B / bank C
  await tab('sample');
  await S(() => { window.__crate.editPad = 0; });
  await click('.lv');
  const lv = await root$((r) => [...r.querySelectorAll('.main-pads .pad small')].map((s) => s.textContent));
  check('16 LEVELS shows +0…+15 st on the pads', lv[12] === '+0ST' && lv[3] === '+15ST', `${lv[12]} … ${lv[3]}`);
  await focusPanel();
  await page.keyboard.down('a'); await wait(30);
  const lvl = await st("JSON.stringify(S.held.get('kKeyA').lvl)");
  await page.keyboard.up('a');
  check('16 LEVELS: pad 5 plays pad 1 four semitones up', lvl === '{"p":"tune","x":4}', lvl);
  await click('.lv');
  await click('.bank[data-bank=B]');
  check('BANK B puts the drums on the pads', (await root$((r) => r.querySelectorAll('.main-pads .pad b')[12].textContent)) === 'KICK');
  await focusPanel();
  await page.keyboard.down('z'); await wait(30);
  check('BANK B: Z plays the kick', (await st("S.held.get('kKeyZ') && S.held.get('kKeyZ').k === 'drum' && S.held.get('kKeyZ').i === 0")));
  await page.keyboard.up('z');
  await click('.bank[data-bank=C]');
  await focusPanel();
  await page.keyboard.press('z');
  check('BANK C: pad 1 mutes the kick', (await st('S.mute.kick === true')));
  await page.keyboard.down('Shift'); await page.keyboard.press('x'); await page.keyboard.up('Shift');
  check('BANK C: Shift+pad 2 solos the snare', (await st('S.solo.snare === true')));
  await page.keyboard.down('1'); await wait(150);
  const stut = await st('S.perf.stuttering');
  await page.keyboard.down('2'); await wait(150);
  const stutSwitch = await st('S.perf.stuttering');
  await page.keyboard.up('1'); await page.keyboard.up('2'); await wait(30);
  check('BANK C: pad 13 stutters while held & switches rates cleanly', stut && stutSwitch && !(await st('S.perf.stuttering')));
  await click('.nr');
  await focusPanel();
  await page.keyboard.down('1'); await wait(250);
  await page.keyboard.up('1');
  await click('.nr');
  check('BANK C: perform pad with Note Repeat ON runs clean', !(await st('S.perf.stuttering')));
  await page.keyboard.down('r'); await wait(100);
  const tape = await st('S.perf.tapeOn');
  await page.keyboard.up('r'); await wait(30);
  check('BANK C: pad 12 tape-stops while held', tape && !(await st('S.perf.tapeOn')));
  await tab('beat');
  await click('.unmute');
  check('UNMUTE ALL clears mutes and solos', (await st('!Object.values(S.mute).some(Boolean) && !Object.values(S.solo).some(Boolean)')));
  await tab('sample');
  await click('.bank[data-bank=A]');
  await click('.play'); await wait(120); await click('.play');
  check('stopPreview clears playhead', (await st('S.playhead === null')));

  // a quick tap while the audio engine is asleep (tab was in the background) must not leave a pad stuck on
  await S(() => { window.__crate.padParams[0].mode = 'gate'; });
  await S(() => window.__crate.ctx.suspend());
  await root$((r) => { const p = r.querySelectorAll('.main-pads .pad')[12]; p.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); p.dispatchEvent(new PointerEvent('pointerup', { bubbles: true })); });
  await wait(600);
  check('quick tap while audio wakes up: pad doesn’t stick', (await st('S.held.size')) === 0 && (await st("S.ctx.state === 'running'")));
  await S(() => { window.__crate.padParams[0].mode = 'oneshot'; });
  await tab('beat');
  await S(() => window.__crate.ctx.suspend());
  await root$((r) => { const b = r.querySelector('.hold[data-perf=tape]'); b.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); b.dispatchEvent(new PointerEvent('pointerup', { bubbles: true })); });
  await wait(600);
  check('quick tap on TAPE STOP doesn’t stick', !(await st('S.perf.tapeOn')) && !(await root$((r) => r.querySelector('.hold[data-perf=tape]').classList.contains('on'))));
  await tab('sample');
});

await section('sequencer', async () => {
  await tab('beat');
  await click('.clear-pat');
  const cell = (row, step) => H.locator('.grid .cell').nth(row * 16 + step);
  await cell(0, 1).click();
  check('step click = hit', (await st('S.patterns.A.rows.kick[1]')) === 2);
  await cell(0, 1).click();
  check('again = ghost note', (await st('S.patterns.A.rows.kick[1]')) === 1);
  await cell(0, 1).click();
  check('again = off', (await st('S.patterns.A.rows.kick[1]')) === 0);
  await click('.groove');
  check('GROOVE loads the kit’s groove and tempo', (await st('S.patterns.A.rows.kick.slice(0, 16).some(Boolean) && S.bpm === 90')));
  await H.locator('.grid .sw').nth(1).click();
  check('swing column: snare gets its own swing', (await st('S.patterns.A.swing.snare')) === 50);
  await H.locator('.grid .sw').nth(1).click();
  await H.locator('.grid .mb').first().click();
  check('M mutes a track', (await st('S.mute.kick === true')));
  await H.locator('.grid .mb').first().click();
  // chops row
  await H.locator('.chop-pads button').nth(2).click();
  await cell(6, 4).click();
  check('CHOPS row places the selected pad', (await st('S.patterns.A.chops[4]')) === 3);
  await cell(6, 4).click();
  // bars + pages
  await click('.barsb[data-bars="2"]');
  check('2 BARS copies bar 1 into bar 2', (await st('S.patterns.A.bars === 2 && S.patterns.A.rows.kick.slice(0, 16).join() === S.patterns.A.rows.kick.slice(16, 32).join()')));
  check('bar pages appear', await root$((r) => !r.querySelector('.pages').hidden && !r.querySelectorAll('.pageb')[1].disabled));
  await H.locator('.pageb').nth(1).click();
  await cell(0, 2).click();
  check('editing on page 2 changes bar 2 only', (await st('S.patterns.A.rows.kick[18] === 2 && S.patterns.A.rows.kick[2] === 0')));
  await click('.barsb[data-bars="1"]');
  // patterns
  await H.locator('.copyto').selectOption('B');
  check('COPY TO B duplicates the pattern', (await st('S.patterns.B.rows.kick.join() === S.patterns.A.rows.kick.join()')));
  await H.locator('.copyto').selectOption('C');
  await H.locator('.patb[data-pat=C]').click();
  await click('.clear-pat');
  await H.locator('.patb[data-pat=A]').click();
  // play + queued switch
  await click('.t-play');
  await wait(500);
  check('PLAY runs the sequencer', (await st('S.playing && S.pos > 2')));
  await H.locator('.patb[data-pat=C]').click();
  const q = await st('S.queued');
  await until("S.playLetter === 'C'", 6000).catch(() => {});
  check('switching pattern while playing waits for the bar end', q === 'C' && (await st("S.playLetter === 'C'")));
  await H.locator('.patb[data-pat=A]').click();
  await focusPanel();
  await page.keyboard.press(' ');
  check('Space stops', !(await st('S.playing')));
  await page.keyboard.press(' ');
  check('Space plays', await st('S.playing'));
  await page.keyboard.press('Escape');
  check('Esc stops', !(await st('S.playing')));
  // song
  await click('.songclr');
  for (const p of ['A', 'B']) await H.locator(`.songadd[data-pat=${p}]`).click();
  await click('.t-song');
  await click('.t-play');
  await wait(3200); // > 1 bar at 90 bpm
  const lcdPos = await root$((r) => r.querySelector('.lcd-pos').textContent);
  check('SONG mode plays the chain', lcdPos.startsWith('SONG 2/2'), lcdPos);
  await click('.t-play');
  await click('.t-song');
  // tempo
  await click('.t-click');
  await click('.t-play'); await wait(600); await click('.t-play');
  await click('.t-click');
  check('metronome plays without errors', errors.length === 0);
  await root$((r) => new Promise((res) => { let n = 0; const id = setInterval(() => { r.querySelector('.t-tap').click(); if (++n === 5) { clearInterval(id); res(); } }, 500); }));
  check('TAP tempo ≈ 120 BPM', near(await st('S.bpm'), 120, 3), await st('S.bpm'));
  await H.locator('.t-bpm').fill('97'); await H.locator('.t-bpm').press('Enter');
  check('typing a BPM sets it', (await st('S.bpm')) === 97);
  await H.locator('.t-bpm').fill('90'); await H.locator('.t-bpm').press('Enter');
  await setRange('swing', 66);
  check('SWING fader', (await st('S.swing')) === 66);
  await setRange('swing', 58);
  // kits
  await click('.clear-pat');
  await click('.groove');
  await H.locator('.kits button', { hasText: 'HOUSE' }).click();
  await until('S.kitBuffers.length === 6');
  await wait(300);
  check('picking a kit loads its sounds and groove', (await st("S.kitId === 'house' && S.bpm === 122")));
  await H.locator('.kits button', { hasText: 'BOOM BAP' }).click();
  await wait(400);
  check('back to Boom Bap', (await st("S.kitId === 'boombap' && S.bpm === 90")));
});

await section('history', async () => {
  await tab('beat');
  const cell = (row, step) => H.locator('.grid .cell').nth(row * 16 + step);
  const k = (i) => st(`S.patterns[S.cur].rows.kick[${i}]`);
  const before = await k(3);
  await cell(0, 3).click();
  await wait(600);
  const after = await k(3);
  await click('.h-undo');
  check('undo a step edit', (await k(3)) === before && after !== before);
  await click('.h-redo');
  check('redo it', (await k(3)) === after);
  // painting several steps quickly = one undo step
  const row = await st('S.patterns[S.cur].rows.snare.slice(0, 16).join()');
  for (const i of [1, 5, 9, 13]) await cell(1, i).click();
  await wait(600);
  await click('.h-undo');
  check('quick edits merge into one undo step', (await st('S.patterns[S.cur].rows.snare.slice(0, 16).join()')) === row);
  await click('.h-redo');
  await click('.h-undo');
  // clear the whole pattern, undo with the keyboard
  const all = await st('JSON.stringify(S.patterns[S.cur].rows)');
  await click('.clear-pat');
  await wait(100);
  await focusPanel();
  await page.keyboard.press('Control+z');
  check('Ctrl+Z brings back a cleared pattern', (await st('JSON.stringify(S.patterns[S.cur].rows)')) === all);
  await page.keyboard.press('Control+Shift+z');
  check('Ctrl+Shift+Z clears it again', (await st('S.patterns[S.cur].rows.kick.every((v) => !v)')));
  await page.keyboard.press('Control+z');
  // tempo + FX + pad params
  const bpm = await st('S.bpm');
  await H.locator('.t-bpm').fill('133'); await H.locator('.t-bpm').press('Enter');
  await tab('fx');
  await H.locator('.fxon[data-mod=reverb]').click();
  await wait(600);
  await click('.h-undo');
  check('undo FX switch', !(await st('S.fx.reverb.on')) && (await st('S.bpm')) === 133);
  await click('.h-undo');
  check('undo tempo', (await st('S.bpm')) === bpm);
  // sample edits: crop, then a fader, undo both, redo both
  await tab('sample');
  const len = await st('S.src[0].length');
  await toWave();
  const wb = await H.locator('.wave').boundingBox();
  await page.mouse.move(wb.x + wb.width * 0.3, wb.y + 40); await page.mouse.down(); await page.mouse.move(wb.x + wb.width * 0.7, wb.y + 40, { steps: 5 }); await page.mouse.up();
  await processed();
  await click('.crop'); await processed();
  await setRange('pitch', 5); await processed(); await wait(500);
  await click('.undo'); await processed();
  check('undo a fader on the sample', (await st('S.pitch')) === 0 && (await st('S.src[0].length')) < len);
  await click('.undo'); await processed();
  check('undo crop', (await st('S.src[0].length')) === len);
  await click('.h-redo'); await processed();
  await click('.h-redo'); await processed();
  check('redo crop + fader', (await st('S.pitch')) === 5 && (await st('S.src[0].length')) < len && near(await st('S.procBuf.duration / (S.src[0].length / S.sr)'), Math.pow(2, -5 / 12), 0.01));
  await click('.undo'); await click('.undo'); await processed();
  // a new edit after undo drops the redo steps
  await setRange('filter', 60); await processed(); await wait(500);
  check('a new edit clears redo', await root$((r) => r.querySelector('.h-redo').disabled));
  await setRange('filter', 100); await processed(); await wait(500);
  // memory: big samples in undo stay under the cap
  await S(() => { window.__orig = window.__crate.src; });
  await S(() => { const f = window.__flip; for (let i = 0; i < 6; i++) { const n = 44100 * 170; f.loadSample([new Float32Array(n).fill(0.1 * (i + 1)), new Float32Array(n)], 'big ' + i, { recent: false, quiet: true }); } });
  await wait(800);
  const bytes = await S(() => { const f = window.__flip, S = f.S; return f.audioBytes([...S.undo, ...S.redo].filter((e) => e.src !== S.src)); });
  const cap = await S(() => window.__flip.UNDO_BYTES);
  check('undo audio stays under the memory cap', bytes <= cap, `${Math.round(bytes / 1e6)} MB ≤ ${Math.round(cap / 1e6)} MB`);
  for (let i = 0; i < 8; i++) await click('.undo');
  await processed();
  check('undo walks back as far as memory allowed, then stops', (await st("S.name.startsWith('big')")) && (await root$((r) => r.querySelector('.h-undo').disabled)), await st('S.name'));
  await S(() => window.__flip.loadSample(window.__orig, 'FLIP test track', { quiet: true }));
  await processed();
  await click('.chop-8'); await processed();
});

await section('lanes', async () => {
  await tab('beat');
  await click('.clear-pat');
  await H.locator('.barsb[data-bars="1"]').click();
  const cell = (row, step) => H.locator('.grid .cell').nth(row * 16 + step);
  for (const s of [0, 4, 8, 12]) await cell(0, s).click(); // kick on every beat
  const kicks = async () => {
    const z = readZip(await download('midipack', 'lanes.zip'));
    return midiNotes(z[Object.keys(z).find((n) => n.endsWith('.mid'))]).filter((x) => x.n === 36);
  };
  const plain = await kicks();
  check('4 kicks to start with', plain.length === 4 * (await st('S.exportBars')), plain.length);
  // velocity: draw the lane down to the bottom across the whole bar
  await H.locator('.laneb[data-lane=vel]').click();
  await H.locator('.lane-track').selectOption('kick');
  await H.locator('.lane').scrollIntoViewIfNeeded();
  const lb = await H.locator('.lane').boundingBox();
  await page.mouse.move(lb.x + 4, lb.y + lb.height * 0.5); await page.mouse.down();
  await page.mouse.move(lb.x + lb.width - 6, lb.y + lb.height * 0.5, { steps: 20 }); await page.mouse.up();
  const v = await st('S.patterns[S.cur].lanes.kick.vel.slice(0, 16)');
  check('drawing the VELOCITY lane sets every step', v.every((x) => x > 35 && x < 65), v.join(','));
  const soft = await kicks();
  check('…and the hits get softer', soft.every((x) => x.v < 80) && plain.every((x) => x.v > 120), `${plain[0].v} → ${soft[0].v}`);
  await H.locator('.lane .lc').nth(0).dblclick();
  check('double-click resets a step', (await st('S.patterns[S.cur].lanes.kick.vel[0]')) === 100);
  // chance
  await H.locator('.laneb[data-lane=prob]').click();
  await H.locator('.lane').scrollIntoViewIfNeeded();
  const lb2 = await H.locator('.lane').boundingBox();
  await page.mouse.move(lb2.x + 4, lb2.y + lb2.height - 1); await page.mouse.down();
  await page.mouse.move(lb2.x + lb2.width - 6, lb2.y + lb2.height - 1, { steps: 20 }); await page.mouse.up();
  check('CHANCE 0 = the kick never plays', (await kicks()).length === 0);
  await S(() => { const p = window.__crate.patterns[window.__crate.cur]; for (let i = 0; i < 16; i++) p.lanes.kick.prob[i] = 50; });
  const a = await kicks(), b = await kicks();
  check('CHANCE 50 = about half, the same in every export', a.length > 2 && a.length < 14 && a.map((x) => x.tick).join() === b.map((x) => x.tick).join(), `${a.length} of 16`);
  await S(() => { const p = window.__crate.patterns[window.__crate.cur]; p.lanes = {}; });
  // roll
  await H.locator('.laneb[data-lane=roll]').click();
  await H.locator('.lane .lc').nth(0).click({ position: { x: 5, y: 2 } });
  check('ROLL lane at the top = 4 hits', (await st('S.patterns[S.cur].lanes.kick.roll[0]')) === 4);
  const r = await kicks();
  const first = r.filter((x) => x.tick < r[0].tick + 120);
  check('…4 kicks inside that one step', first.length === 4 && r.length === 7 * (await st('S.exportBars')), `${first.length} in step 1`);
  await S(() => { window.__crate.patterns[window.__crate.cur].lanes = {}; });
  // nudge: one kick pushed half a step late
  for (const s of [4, 8, 12]) await cell(0, s).click();
  await S(() => { const S = window.__crate; S.swing = 50; S.humanize = 0; S.fx.side.on = false; });
  const on0 = firstOnset(await download('drums', 'nudge0.wav'));
  await S(() => { const S = window.__crate; S.patterns[S.cur].lanes = { kick: { nudge: new Array(128).fill(0) } }; S.patterns[S.cur].lanes.kick.nudge[0] = 50; S.editVer++; });
  const on1 = firstOnset(await download('drums', 'nudge50.wav'));
  const half = await st('15 / S.bpm / 2');
  check('NUDGE +50 plays the step half a step late', near(on1 - on0, half, 0.004), `${((on1 - on0) * 1000).toFixed(1)} ms, want ${(half * 1000).toFixed(1)}`);
  // live playback with all lanes in use doesn't error
  await S(() => { const S = window.__crate; S.patterns[S.cur].lanes = { kick: { roll: new Array(128).fill(3), prob: new Array(128).fill(70), vel: new Array(128).fill(60), nudge: new Array(128).fill(-20) } }; });
  await click('.t-play'); await wait(1500); await click('.t-play');
  check('playing with every lane in use runs clean', errors.length === 0);
  // 8-bar patterns
  await H.locator('.barsb[data-bars="8"]').click();
  check('8 BARS: pattern is 8 bars with 8 pages', (await st('S.patterns[S.cur].bars')) === 8 && (await root$((r) => !r.querySelectorAll('.pageb')[7].disabled)));
  check('…bar 1 copied (lanes too)', (await st('S.patterns[S.cur].rows.kick[112] === S.patterns[S.cur].rows.kick[0] && S.patterns[S.cur].lanes.kick.roll[112] === 3')));
  await H.locator('.pageb').nth(7).click();
  await cell(1, 15).click();
  check('editing bar 8', (await st('S.patterns[S.cur].rows.snare[127]')) === 2);
  await H.locator('.t-bpm').fill('120'); await H.locator('.t-bpm').press('Enter');
  const w = wavInfo(await download('beat', 'eight.wav'));
  check('8-bar beat exports 8 bars', near(w.seconds, 16, 0.03), `${w.seconds.toFixed(2)}s`);
  await click('.clear-pat');
  await H.locator('.barsb[data-bars="1"]').click();
  await H.locator('.t-bpm').fill('90'); await H.locator('.t-bpm').press('Enter');
  await S(() => { const S = window.__crate; S.swing = 58; S.humanize = 3; });
  await click('.groove');
});

await section('groove', async () => {
  await tab('beat');
  const len0 = await st('S.src[0].length');
  await S(() => { window.__keep = { src: window.__crate.src, markers: window.__crate.markers.slice() }; });
  // a 2-bar loop at 90 BPM, played with a lazy feel: off-beat 16ths 0.3 step late, off-beat 8ths 0.1 late
  await S(() => {
    const S = window.__crate, sr = S.sr, sd = 60 / 90 / 4, n = Math.round(sd * 32 * sr);
    const L = new Float32Array(n), R = new Float32Array(n);
    let seed = 1; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
    for (let k = 0; k < 32; k++) {
      const late = k % 2 ? 0.3 : k % 4 === 2 ? 0.1 : 0;
      const at = Math.round((k + late) * sd * sr), amp = k % 4 === 0 ? 0.9 : 0.5;
      for (let i = 0; i < sr * 0.05 && at + i < n; i++) { const v = rnd() * amp * Math.exp(-i / (sr * 0.008)); L[at + i] += v; R[at + i] += v; }
    }
    S.bpm = 90; S.swing = 50; S.humanize = 0;
    window.__flip.loadSample([L, R], 'lazy hats', { quiet: true });
  });
  await processed();
  await click('.sgroove');
  const g = await st('S.groove');
  check('reads the groove of the sample', (await st('S.grooveOn')) && near(g[1], 0.3, 0.04) && near(g[3], 0.3, 0.04) && near(g[2], 0.1, 0.04) && near(g[4], 0, 0.03), g.slice(0, 5).map((x) => x.toFixed(2)).join(' '));
  check('groove display shows it', /8THS \+\d+MS/.test(await root$((r) => r.querySelector('.groove-note').textContent)), await root$((r) => r.querySelector('.groove-note').textContent));
  // hats on every 16th follow the sample's timing (checked in the MIDI the export writes)
  await click('.clear-pat');
  const cell = (row, step) => H.locator('.grid .cell').nth(row * 16 + step);
  for (let s = 0; s < 4; s++) await cell(2, s).click();
  const notes = async () => { const z = readZip(await download('midipack', 'groove.zip')); return midiNotes(z[Object.keys(z).find((n) => n.endsWith('.mid'))]); };
  const m = await notes();
  const hat = m.filter((x) => x.n === 42).slice(0, 4).map((x) => x.tick / (m.ppq / 4));
  check('drums play in the sample’s pocket', near(hat[1], 1.3, 0.03) && near(hat[2], 2.1, 0.03) && near(hat[0], 0, 0.01), hat.map((x) => x.toFixed(2)).join(' '));
  // a track with its own swing ignores the groove
  await H.locator('.grid .sw').nth(2).click();
  const sw = (await notes()).filter((x) => x.n === 42).slice(0, 2).map((x) => x.tick / (m.ppq / 4));
  check('a track’s own swing still wins', near(sw[1], 1, 0.01), sw.map((x) => x.toFixed(2)).join(' '));
  for (let i = 0; i < 7; i++) await H.locator('.grid .sw').nth(2).click(); // back to G
  await click('.sgroove');
  const off = (await notes()).filter((x) => x.n === 42).slice(0, 2).map((x) => x.tick / (m.ppq / 4));
  check('groove off = straight (global swing 50)', near(off[1], 1, 0.01));
  // a sample out of time with the beat can't give a groove
  await H.locator('.t-bpm').fill('97'); await H.locator('.t-bpm').press('Enter');
  await click('.sgroove');
  check('needs the sample in time first', !(await st('S.grooveOn')) && /FIT|MATCH/.test(await root$((r) => r.querySelector('.lcd-msg').textContent)));
  await H.locator('.t-bpm').fill('90'); await H.locator('.t-bpm').press('Enter');
  await S(() => { const S = window.__crate; S.swing = 58; S.humanize = 3; window.__flip.loadSample(window.__keep.src, 'FLIP test track', { quiet: true }); S.markers = window.__keep.markers; });
  await processed();
  await click('.clear-pat'); await click('.groove');
  check('back to the test track', (await st('S.src[0].length')) === len0);
  await tab('sample');
});

await section('hq', async () => {
  await tab('sample');
  await S(() => { window.__keep = { src: window.__crate.src, markers: window.__crate.markers.slice(), name: window.__crate.name }; });
  // measuring helpers, run in the page on the processed sample
  await S(() => {
    window.__purity = (freqs) => { // share of the energy that sits exactly on the expected notes
      const S = window.__crate, d = S.procBuf.getChannelData(0), sr = S.sr;
      const a = Math.floor(d.length * 0.25), n = Math.floor(d.length * 0.5);
      let tot = 0; for (let i = a; i < a + n; i++) tot += d[i] * d[i];
      let on = 0;
      for (const f of freqs) { // power of a sine at exactly f: (2|X|/sum(window))² / 2
        let re = 0, im = 0; const w = (2 * Math.PI * f) / sr;
        for (let i = 0; i < n; i++) { const h = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n); re += d[a + i] * h * Math.cos(w * i); im += d[a + i] * h * Math.sin(w * i); }
        const A = (Math.hypot(re, im) * 2) / (n * 0.5); on += (A * A) / 2;
      }
      tot /= n;
      return on / tot;
    };
    window.__centroid = () => { // where the vowel's energy sits (spectral centroid, 200 Hz–5 kHz)
      const S = window.__crate, d = S.procBuf.getChannelData(0), sr = S.sr, N = 8192;
      const a = Math.floor(d.length / 2 - N / 2);
      let num = 0, den = 0;
      for (let f = 200; f < 5000; f += 25) { let re = 0, im = 0; const w = (2 * Math.PI * f) / sr;
        for (let i = 0; i < N; i += 2) { const h = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N); re += d[a + i] * h * Math.cos(w * i); im += d[a + i] * h * Math.sin(w * i); }
        const m = Math.hypot(re, im); num += f * m; den += m; }
      return num / den;
    };
  });
  // a sustained chord
  await S(() => {
    const S = window.__crate, sr = S.sr, n = Math.round(2.5 * sr), L = new Float32Array(n);
    [220, 277.18, 329.63].forEach((f) => { for (let i = 0; i < n; i++) L[i] += 0.2 * Math.sin((2 * Math.PI * f * i) / sr); });
    window.__flip.loadSample([L, L.slice()], 'chord', { quiet: true });
  });
  await processed();
  if (await st('S.link')) await click('.vinyl');
  await setRange('pitch', 5); await processed();
  const want = [220, 277.18, 329.63].map((f) => f * Math.pow(2, 5 / 12));
  const pW = await S((w) => window.__purity(w), want);
  let lt = await longTasks(async () => { await click('.hq'); await processed(); });
  const pH = await S((w) => window.__purity(w), want);
  check('HQ: cleaner pitch-shift on a chord', pH > 0.9 && pH > pW, `on the notes: WSOLA ${(pW * 100).toFixed(1)}% · HQ ${(pH * 100).toFixed(1)}%`);
  check('HQ never freezes the page', lt < 200, `longest task ${lt} ms`);
  await setRange('pitch', 0); await setRange('speed', 80); await processed();
  check('HQ: speed 80% = 1.25× longer', near(await st('S.procBuf.duration / (S.src[0].length / S.sr)'), 1.25, 0.01));
  await setRange('speed', 100); await processed();
  // a sung "ah": 140 Hz voice through two formants (700 Hz, 1150 Hz)
  await S(() => {
    const S = window.__crate, sr = S.sr, n = Math.round(2.5 * sr), x = new Float32Array(n);
    for (let i = 0; i < n; i += Math.round(sr / 140)) x[i] = 1;
    const res = (inp, f, bw) => { const r = Math.exp((-Math.PI * bw) / sr), c = 2 * r * Math.cos((2 * Math.PI * f) / sr), o = new Float32Array(inp.length); for (let i = 2; i < inp.length; i++) o[i] = inp[i] + c * o[i - 1] - r * r * o[i - 2]; return o; };
    const a = res(x, 700, 90), b = res(x, 1150, 110), y = new Float32Array(n);
    let pk = 0; for (let i = 0; i < n; i++) { y[i] = a[i] + 0.7 * b[i]; pk = Math.max(pk, Math.abs(y[i])); }
    for (let i = 0; i < n; i++) y[i] *= 0.5 / pk;
    window.__flip.loadSample([y, y.slice()], 'ah', { quiet: true });
  });
  await processed();
  const c0 = await S(() => window.__centroid());
  await setRange('pitch', 7); await processed();
  const cF = await S(() => window.__centroid());
  lt = await longTasks(async () => { await click('.fkeep'); await processed(); });
  const cK = await S(() => window.__centroid());
  check('without KEEP VOICE the vowel moves up with the pitch', cF / c0 > 1.3, `×${(cF / c0).toFixed(2)}`);
  check('KEEP VOICE: +7 st, the vowel stays put', near(cK / c0, 1, 0.12), `×${(cK / c0).toFixed(2)}`);
  check('KEEP VOICE never freezes the page', lt < 200, `longest task ${lt} ms`);
  await setRange('formant-shift', 4); await processed();
  const cS = await S(() => window.__centroid());
  check('FORMANT +4 moves just the vowel up', cS / cK > 1.12 && cS / cK < 1.5, `×${(cS / cK).toFixed(2)}`);
  check('the pitch itself is still +7', near(await st('S.procBuf.duration / (S.src[0].length / S.sr)'), 1, 0.01));
  // put everything back
  await setRange('formant-shift', 0); await click('.fkeep'); await click('.hq'); await setRange('pitch', 0); await click('.vinyl');
  await S(() => { const S = window.__crate; window.__flip.loadSample(window.__keep.src, window.__keep.name, { quiet: true }); S.markers = window.__keep.markers; });
  await processed();
});

await section('recording', async () => {
  await tab('beat');
  await click('.erase');
  await H.locator('.recq').selectOption('3'); // 1/16
  await click('.t-rec');
  await click('.t-play');
  await wait(400);
  await focusPanel();
  for (const k of ['z', 'x', 'c']) { await page.keyboard.press(k); await wait(330); }
  await click('.t-play');
  const ev = await st('S.patterns.A.events.map((e) => e.t)');
  check('REC stores pad hits', ev.length >= 3, `${ev.length} hits`);
  check('hits are quantized to 1/16', ev.every((t) => Math.abs(t - Math.round(t)) < 1e-6), ev.join(','));
  check('recorded hits show as dots', (await root$((r) => r.querySelectorAll('.cell.recd').length)) >= 1);
  // note repeat
  await tab('sample');
  await click('.bank[data-bank=B]');
  await click('.nr');
  await H.locator('.nr-r').selectOption('3');
  await click('.t-play');
  await wait(300);
  const before = await st('S.patterns.A.events.length');
  await focusPanel();
  await page.keyboard.down('c'); await wait(1000); await page.keyboard.up('c');
  await click('.t-play');
  const rolled = (await st('S.patterns.A.events.length')) - before;
  check('NOTE REPEAT records a hat roll', rolled >= 4, `${rolled} hits in 1 s`);
  await click('.nr'); await click('.bank[data-bank=A]');
  await tab('beat');
  await click('.undo-take');
  check('UNDO TAKE removes the last pass', (await st('S.patterns.A.events.length')) === before);
  await click('.erase');
  check('ERASE REC clears recorded hits', (await st('S.patterns.A.events.length')) === 0);
  await click('.t-rec');
});

await section('stems', async () => {
  await tab('stems');
  const freeze = await longTasks(async () => { await click('.split'); await until('S.stems.result && !S.stems.busy', 60000); });
  check('SPLIT makes 4 stems', await st("['drums','bass','vocals','music'].every((n) => S.stems.result[n][0].length === S.stems.result.drums[0].length)"));
  check('split didn’t freeze the page', freeze < 300, `longest task ${freeze} ms`);
  const recon = await st('(() => { const r = S.stems.result, n = r.drums[0].length, a = S.src[0]; const st = Math.floor(S.sel[0] * a.length); let e = 0; for (let i = 0; i < n; i += 3) e = Math.max(e, Math.abs(r.drums[0][i] + r.bass[0][i] + r.vocals[0][i] + r.music[0][i] - a[st + i])); return e; })()');
  check('stems add back up to the original', recon < 1e-3, recon.toExponential(1));
  await H.locator('.strip').nth(0).locator('.m').click();
  await click('.stem-play'); await wait(300); await click('.stem-play');
  const name0 = await st('S.name');
  await click('.stem-use');
  await processed();
  check('USE AS SAMPLE drops the muted drums', (await st('S.name')).includes('[bass+vocals+music]'));
  await tab('sample');
  await click('.undo'); await processed();
  check('UNDO brings the full sample back', (await st('S.name')) === name0);
  await tab('stems');
  const z = readZip(await downloadVia('.stem-exp', 'stems.zip'));
  check('stems export: 4 WAVs', Object.keys(z).filter((n) => n.endsWith('.wav')).length === 4);
});

await section('fx', async () => {
  await tab('fx');
  for (const m of ['sat', 'lofi', 'delay', 'reverb', 'side']) await H.locator(`.fxon[data-mod=${m}]`).click();
  check('all FX switch on', (await st("['sat','lofi','delay','reverb','side'].every((m) => S.fx[m].on)")));
  const cap = H.locator('.module[data-mod=reverb] .knob').first().locator('.cap');
  const b = await cap.boundingBox();
  const s0 = await st('S.fx.reverb.size');
  await page.mouse.move(b.x + 19, b.y + 19); await page.mouse.down(); await page.mouse.move(b.x + 19, b.y - 20, { steps: 5 }); await page.mouse.up();
  check('dragging a knob up turns it up', (await st('S.fx.reverb.size')) > s0);
  await H.locator('.rt[data-route=drums]').click();
  check('route buttons', (await st('S.fx.route.drums')));
  await H.locator('.rt[data-route=drums]').click();
  await tab('disk');
  const fx = wavInfo(await download('sample', 'sample_fx.wav'));
  const dry = await st('S.procBuf.duration');
  check('sample export prints the FX tail', fx.seconds > dry + 1, `${dry.toFixed(2)}s → ${fx.seconds.toFixed(2)}s`);
  check('sample export never clips', fx.peak <= 1.0 && fx.clipped < 0.001, `peak ${fx.peak.toFixed(3)}`);
  await tab('fx');
  await click('.fx-reset');
  check('RESET turns FX off', !(await st("['sat','lofi','delay','reverb','side'].some((m) => S.fx[m].on)")));
  // perform strip
  await tab('beat');
  await click('.t-play'); await wait(300);
  const tb = await H.locator('.hold[data-perf=tape]').boundingBox();
  await page.mouse.move(tb.x + 10, tb.y + 10); await page.mouse.down(); await wait(150);
  const on = await st('S.perf.tapeOn');
  await page.mouse.up();
  check('TAPE STOP button works while held', on && !(await st('S.perf.tapeOn')));
  const pk = H.locator('.perf-knob .cap'); const pb = await pk.boundingBox();
  await page.mouse.move(pb.x + 19, pb.y + 19); await page.mouse.down(); await page.mouse.move(pb.x + 19, pb.y + 60, { steps: 4 }); await page.mouse.up();
  check('DJ FILTER knob turns to low-pass', (await st('S.perfFilter')) < 0);
  await pk.dblclick();
  check('DJ FILTER double-click = off', (await st('S.perfFilter')) === 0);
  await click('.t-play');
});

await section('keys', async () => {
  await tab('keys');
  check('key detected from the sample', /KEY [A-G]/.test(await root$((r) => r.querySelector('.lcd-key').textContent)), await root$((r) => r.querySelector('.lcd-key').textContent));
  await click('.gen');
  const chords = await root$((r) => [...r.querySelectorAll('.chord-strip span')].map((s) => s.textContent));
  check('GENERATE writes 4 chords', chords.length === 4 && chords.every(Boolean), chords.join(' '));
  for (const s of ['key', 'sample']) { await H.locator(`.src[data-src=${s}]`).click(); await click('.gen'); }
  await H.locator('.lay[data-lay=bass]').click();
  await H.locator('.kbars').selectOption('8'); await click('.gen');
  check('8 bars = 8 chord slots', (await root$((r) => r.querySelectorAll('.chord-strip span').length)) === 8);
  await H.locator('.kbars').selectOption('4'); await click('.gen');
  await click('.kplay'); await wait(800); await click('.kplay');
  check('keys play with the beat', errors.length === 0);
  await tab('disk');
  const k = wavInfo(await download('keys', 'keys.wav'));
  check('KEYS export has sound', k.rms > 0.005, `rms ${k.rms.toFixed(4)}`);
  const m = midiInfo(await download('midi', 'keys.mid'));
  check('KEYS MIDI is a valid MIDI file with notes', m.ok && m.notes > 10, `${m.tracks} tracks, ${m.notes} notes`);
});

await section('exports', async () => {
  await tab('disk');
  const pads = (await st('S.markers.length')) + 1;
  const chops = readZip(await download('chops', 'chops.zip'));
  check('CHOPS: one WAV per pad', Object.keys(chops).length === pads, `${Object.keys(chops).length}/${pads}`);
  await S(() => { window.__crate.padParams[0].fadeOut = 100; });
  const faded = readZip(await download('chops', 'chops_fade.zip'));
  await S(() => { window.__crate.padParams[0].fadeOut = 0; });
  const tail = (z) => { const w = wavInfo(Object.values(z)[0]); return w.tailRms; };
  check('FADE OUT fades the end of the chop', tail(faded) < tail(chops) * 0.5, `${tail(chops).toFixed(4)} → ${tail(faded).toFixed(4)}`);
  const beat = wavInfo(await download('beat', 'beat.wav'));
  const want = await st('Math.max(S.patterns[S.cur].bars * 16, S.exportBars * 16) * 15 / S.bpm');
  check('BEAT: right length, valid WAV', beat.ok && near(beat.seconds, want, 0.03), `${beat.seconds.toFixed(2)}s`);
  check('BEAT never clips', beat.clipped < 0.001, `${(beat.clipped * 100).toFixed(3)}%`);
  await S(() => { window.__crate.song.chain = ['A', 'B']; window.__crate.song.on = true; });
  const songWav = wavInfo(await download('beat', 'song_beat.wav'));
  const songWant = await st('(S.patterns.A.bars + S.patterns.B.bars) * 16 * 15 / S.bpm');
  await S(() => { window.__crate.song.on = false; window.__crate.song.chain = ['A']; });
  check('SONG export renders the full song chain', songWav.ok && near(songWav.seconds, songWant, 0.03), `${songWav.seconds.toFixed(2)}s`);
  const drums = wavInfo(await download('drums', 'drums.wav'));
  await S(() => { window.__crate.mute.kick = true; });
  const nokick = wavInfo(await download('drums', 'drums_nokick.wav'));
  await S(() => { window.__crate.mute.kick = false; });
  check('muted tracks are left out of exports', nokick.rms < drums.rms * 0.7);
  const tracks = readZip(await download('tracks', 'tracks.zip'));
  check('TRACKS: one WAV per busy track', Object.keys(tracks).length >= 4, Object.keys(tracks).join(' '));
  const lens = Object.values(tracks).map((b) => wavInfo(b).seconds);
  check('TRACKS all line up (same length)', lens.every((l) => near(l, lens[0], 0.001)));
  const mp = readZip(await download('midipack', 'midipack.zip'));
  const names = Object.keys(mp);
  check('MIDI PACK: .mid + chops + drums', names.some((n) => n.endsWith('.mid')) && names.some((n) => n.startsWith('chops/')) && names.some((n) => n.startsWith('drums/')));
  const mid = midiInfo(mp[names.find((n) => n.endsWith('.mid'))]);
  check('MIDI PACK: beat MIDI has drum notes', mid.ok && mid.notes > 4, `${mid.notes} notes`);
  const kit = readZip(await download('kit', 'kit.zip'));
  check('DRUM KIT: 6 one-shots', Object.keys(kit).length === 6);
  const raw = wavInfo(await download('raw', 'raw.wav'));
  check('RAW: the untouched capture', near(raw.seconds, await st('S.src[0].length / S.sr'), 0.001));
  await S(() => { window.__crate.loopSample = true; });
  await click('[data-exp=resample]');
  await until("S.name.startsWith('Resample')", 30000);
  await processed();
  const rs = await st('S.src[0].length / S.sr / (S.patterns[S.cur].bars * 240 / S.bpm)');
  check('RESAMPLE turns the beat into a new sample', (await st('S.loopSample === false')) && near(rs, 1, 0.01), `length ${rs.toFixed(3)} × pattern`);
  await tab('sample');
  await click('.undo'); await processed();
  await tab('disk');
});

await section('drag', async () => {
  await tab('sample');
  // a drag needs its file ready at once: hovering the chip renders it
  const drag = (id) => root$((r, id) => {
    const b = r.querySelector(`[data-drag="${id}"]`);
    const dt = new DataTransfer();
    const ev = new DragEvent('dragstart', { dataTransfer: dt, bubbles: true, cancelable: true });
    b.dispatchEvent(ev);
    return { prevented: ev.defaultPrevented, url: dt.getData('DownloadURL') };
  }, id);
  const fileOf = (u) => page.evaluate(async (u) => { const url = u.slice(u.indexOf(':blob:') + 1); return [...new Uint8Array(await (await fetch(url)).arrayBuffer())]; }, u);
  const n = await st('S.markers.length + 1');
  check('one drag chip per pad, plus the sample', (await root$((r) => r.querySelectorAll('.drag-sample .dchip').length)) === n + 1);
  await S(() => { window.__crate.editVer++; }); // something changed: the cached file is stale
  const early = await drag('pad0');
  check('dragging before the file is ready asks to try again', early.prevented);
  await H.locator('[data-drag=pad0]').hover();
  await H.locator('[data-drag=pad0].ready').waitFor({ timeout: 10000 });
  const d = await drag('pad0');
  check('drag carries a WAV file for the DAW', !d.prevented && /^audio\/wav:.+_chop01\.wav:blob:/.test(d.url), d.url.slice(0, 60));
  const w = wavInfo(Buffer.from(await fileOf(d.url)));
  const padLen = await st('(S.markers[0]) * S.procBuf.duration');
  check('…the pad as it sounds', w.ok && near(w.seconds, padLen, 0.25), `${w.seconds.toFixed(2)}s`);
  await tab('beat');
  await H.locator('[data-drag=beat]').hover();
  await H.locator('[data-drag=beat].ready').waitFor({ timeout: 15000 });
  const bd = await drag('beat');
  const bw = wavInfo(Buffer.from(await fileOf(bd.url)));
  const want = await st('Math.max(S.patterns[S.cur].bars * 16, S.exportBars * 16) * 15 / S.bpm');
  check('BEAT chip drags the whole beat', bw.ok && near(bw.seconds, want, 0.03), `${bw.seconds.toFixed(2)}s`);
  const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 30000 }), H.locator('[data-drag=drums]').click()]);
  check('clicking a chip downloads it instead', /^FLIP_drums_/.test(dl.suggestedFilename()), dl.suggestedFilename());
  await tab('sample');
  await H.locator('[data-drag=pad0]').hover(); await wait(500);
  await setRange('filter', 60); await processed(); await wait(550);
  await H.locator('[data-drag=pad0]').hover(); await wait(500);
  await click('.h-undo'); await processed();
  check('undo invalidates drag-to-DAW cache', (await drag('pad0')).prevented);
  await setRange('filter', 100); await processed();
});

await section('crate', async () => {
  await tab('sample');
  const name0 = await st('S.name'), len0 = await st('S.src[0].length');
  const selDur = await st('S.procBuf.duration');
  await click('.crate-add');
  await tab('pad');
  await S(() => { window.__crate.editPad = 15; });
  await click('.crate-pad');
  check('+ CRATE on empty pad handles cleanly', (await root$((r) => r.querySelector('.lcd-msg').textContent)).includes('NO CHOP'));
  await S(() => { window.__crate.editPad = 2; });
  await click('.crate-pad');
  await tab('disk');
  await wait(400);
  const items = () => root$((r) => [...r.querySelectorAll('.cratelist .crate-it')].map((e) => [e.querySelector('span').textContent, e.querySelector('small').textContent]));
  let list = await items();
  check('+ CRATE keeps the selection and a pad', list.length === 2 && list.some(([n]) => / pad 3$/.test(n)), JSON.stringify(list));
  const row = (i) => H.locator('.cratelist .crate-it').nth(i);
  await row(0).locator('.ctag-sel').selectOption('vocal');
  await wait(300);
  await H.locator('.ctag[data-tag=vocal]').click();
  await wait(300);
  check('tags filter the crate', (await items()).length === 1);
  await H.locator('.ctag[data-tag=all]').click(); await wait(300);
  await row(0).locator('.cplay').click();
  // LOAD the full-selection item (the older one, at the bottom)
  await row(1).locator('.cload').click();
  await processed();
  check('LOAD makes it the sample', (await st('S.name')) === name0 && near(await st('S.src[0].length / S.sr'), selDur, 0.01));
  await click('.h-undo'); await processed();
  check('…and undo brings the old one back', (await st('S.src[0].length')) === len0);
  // a pad onto the snare row
  await S(() => { window.__snare0 = window.__crate.kitBuffers[1]; });
  const kit0 = await st('S.kitId');
  await row(0).locator('.crow').selectOption('1');
  await wait(500);
  check('→ DRUM ROW puts it on the snare', await st("S.kitId === 'custom' && S.labels[1] === 'FLIP test'"), await st('S.labels[1]'));
  const snareDur = await st('S.kitBuffers[1].duration');
  const padDur = await st('(S.markers[2] - S.markers[1]) * S.procBuf.duration');
  check('…with the pad’s sound', near(snareDur, padDur, 0.3), `${snareDur.toFixed(2)}s vs pad ${padDur.toFixed(2)}s`);
  await click('.h-undo'); await wait(600);
  check('undo puts the kit back', (await st('S.kitId')) === kit0 && (await S(() => window.__crate.kitBuffers[1] === window.__snare0)));
  await click('.h-redo'); await wait(300);
  check('redo brings the custom snare back', (await st("S.kitId === 'custom'")) && (await S(() => window.__crate.kitBuffers[1] !== window.__snare0)) && near(await st('S.kitBuffers[1].duration'), snareDur, 0.001));
  await click('.h-undo'); await wait(600);
  check('each crate sound can be dragged out', (await root$((r) => r.querySelectorAll('.cratelist [data-drag^=crate]').length)) === 2);
  const del = () => row(0).locator('.cdel');
  await del().click(); await del().click(); await wait(400);
  check('DEL (twice) removes it', (await items()).length === 1);
  await page.reload();
  await page.waitForFunction(() => window.__crate);
  await wait(800);
  if (await root$((r) => r.querySelector('.panel').hidden)) await click('.pill');
  if (await root$((r) => r.querySelector('.panel').classList.contains('simple'))) await click('.pro-btn');
  await until('S.src && S.procBuf', 15000);
  await tab('disk'); await wait(300);
  check('the crate is still there after a reload', (await items()).length === 1);
  await tab('sample');
});

await section('projects', async () => {
  await tab('disk');
  await H.locator('.proj-name').fill('TEST ONE');
  await click('.psave');
  await wait(500);
  check('SAVE lists the project', (await H.locator('.projlist').textContent()).includes('TEST ONE'));
  const len = await st('S.src[0].length');
  const file = await downloadVia('.pexp', 'project.zip');
  check('project file has the settings and the sample', (() => { const z = readZip(file); return !!z['project.json'] && !!z['sample.wav']; })());
  await click('.pnew');
  check('NEW asks first', (await H.locator('.pnew').textContent()) === 'SURE?' && (await st('!!S.src')));
  await click('.pnew'); await wait(2100);
  check('NEW clears the session', (await st('!S.src && S.projName === "UNTITLED"')));
  await page.reload();
  await page.waitForFunction(() => window.__crate);
  await wait(600);
  if (await root$((r) => r.querySelector('.panel').hidden)) await click('.pill');
  if (await root$((r) => r.querySelector('.panel').classList.contains('simple'))) await click('.pro-btn');
  await tab('disk');
  check('NEW clears autosaved sample across reload', (await st('!S.src')));
  await H.locator('.projlist .it', { hasText: 'TEST ONE' }).locator('button', { hasText: 'LOAD' }).click();
  await until('S.src', 10000); await processed();
  check('LOAD brings the project back', (await st('S.src[0].length')) === len && (await st('S.projName')) === 'TEST ONE');
  await tab('beat');
  await H.locator('.kit-file').setInputFiles({ name: 'custom_kick.wav', mimeType: 'audio/wav', buffer: fs.readFileSync(file) ? Buffer.from(readZip(file)['sample.wav']) : Buffer.alloc(0) });
  await until("S.kitId === 'custom'", 10000);
  check('custom drum sound upload switches to custom kit', (await st("S.kitId === 'custom' && S.labels[0] === 'custom_ki'")));
  await H.locator('.kits button', { hasText: 'BOOM BAP' }).click();
  await until("S.kitId === 'boombap'");
  await tab('disk');
  await click('.pnew'); await click('.pnew'); await wait(300);
  await H.locator('.proj-file').setInputFiles(file);
  await until('S.src', 10000); await processed();
  check('IMPORT restores a project file', near(await st('S.src[0].length'), len, 2) && (await st('S.projName')) === 'TEST ONE');
  const del = H.locator('.projlist .it', { hasText: 'TEST ONE' }).locator('button').nth(1);
  await del.click(); await wait(300);
  await H.locator('.projlist .it', { hasText: 'TEST ONE' }).locator('button').nth(1).click(); await wait(400);
  check('DEL (twice) deletes it', !(await H.locator('.projlist').textContent()).includes('TEST ONE'));
  await H.locator('.proj-name').fill('AUTO');
  await H.locator('.proj-name').press('Enter');
  await wait(3800);
  await page.reload();
  await page.waitForFunction(() => window.__crate);
  await wait(600);
  if (await root$((r) => r.querySelector('.panel').hidden)) await click('.pill');
  await until('S.src && S.procBuf', 15000).catch(() => {});
  check('reloading brings the last session back', (await st('!!S.src && S.projName === "AUTO"')));
  // (the PRO preference lives in chrome.storage, which the test page doesn't have)
  if (await root$((r) => r.querySelector('.panel').classList.contains('simple'))) await click('.pro-btn');
});

await section('midi', async () => {
  await tab('midi');
  await click('.midi-connect');
  check('CONNECT finds the controller', (await H.locator('.midi-status').textContent()).includes('Test Controller'));
  await midi([0x90, 36, 64]); await wait(40);
  const v = await st("S.held.get('n36') && S.held.get('n36').vel");
  await midi([0x80, 36, 0]); await wait(20);
  check('note 36 plays pad 1 with velocity', v > 0.4 && v < 0.75 && !(await st("S.held.has('n36')")), `vel ${v && v.toFixed(2)}`);
  await H.locator('.vel[data-vel=full]').click();
  await midi([0x90, 37, 30]); await wait(40);
  check('FULL velocity = every hit at max', (await st("S.held.get('n37') && S.held.get('n37').vel")) === 1);
  await midi([0x80, 37, 0]);
  await H.locator('.vel[data-vel=on]').click();
  await click('.pad-learn');
  await midi([0x90, 48, 100]); await midi([0x90, 49, 100]);
  await click('.pad-learn');
  check('LEARN PADS maps controller pads in order', (await st('S.midi.padNotes.slice(0, 2).join()')) === '48,49');
  await click('.pad-reset');
  check('RESET maps C1–D#2', (await st('S.midi.padNotes[0] === 36 && S.midi.padNotes[15] === 51')));
  await click('.midi-learn');
  await tab('fx');
  await H.locator('.module[data-mod=delay] .knob').nth(3).locator('.cap').dispatchEvent('pointerdown');
  await midi([0xb0, 21, 10]);
  await tab('sample');
  await H.locator('.pitch').dispatchEvent('pointerdown');
  await midi([0xb0, 22, 10]);
  await H.locator('.t-play').dispatchEvent('pointerdown');
  await midi([0x90, 60, 100]); await midi([0x80, 60, 0]);
  await tab('midi');
  await click('.midi-learn');
  check('3 mappings learned', (await st('Object.keys(S.midi.map).length')) === 3, JSON.stringify(await st('S.midi.map')));
  await midi([0xb0, 21, 64]);
  check('CC 21 → delay mix', (await st('S.fx.delay.mix')) === 50);
  await midi([0xb0, 22, 127]); await wait(50);
  check('CC 22 → pitch fader', (await st('S.pitch')) === 12);
  await midi([0xb0, 22, 64]); await processed();
  await midi([0x90, 60, 100]); await wait(200);
  check('note 60 → PLAY', await st('S.playing'));
  await midi([0x80, 60, 0]); await midi([0x90, 60, 100]); await midi([0x80, 60, 0]);
  check('note 60 again → STOP', !(await st('S.playing')));
  await click('.midi-learn');
  await click('.pro-btn');
  check('leaving PRO mode cancels MIDI LEARN', !(await st('S.learn')));
  await click('.pro-btn');
  await tab('midi');
  await click('.learn-clear');
  check('CLEAR ALL removes mappings', (await st('Object.keys(S.midi.map).length')) === 0);
  await H.locator('.clk[data-clk=ext]').click();
  await S(() => { let t = 5000; for (let i = 0; i < 48; i++) { window.__midiSend([0xf8], t); t += 60000 / (100 * 24); } });
  check('EXTERNAL clock sets the tempo', near(await st('S.bpm'), 100, 0.2), await st('S.bpm'));
  await midi([0xfa]); await wait(200);
  const started = await st('S.playing');
  await midi([0xfc]); await wait(100);
  check('MIDI start/stop runs the transport', started && !(await st('S.playing')));
  await H.locator('.clk[data-clk=int]').click();
  await H.locator('.t-bpm').fill('90'); await H.locator('.t-bpm').press('Enter');
});

await section('window', async () => {
  const p0 = await H.locator('.panel').boundingBox();
  await page.mouse.move(p0.x + 200, p0.y + 15); await page.mouse.down(); await page.mouse.move(p0.x + 100, p0.y + 45, { steps: 5 }); await page.mouse.up();
  const p1 = await H.locator('.panel').boundingBox();
  check('dragging the top bar moves the panel', near(p1.x, p0.x - 100, 3) && near(p1.y, p0.y + 30, 3));
  await click('.min');
  check('– shrinks it to the FLIP button', await root$((r) => r.querySelector('.panel').hidden && !r.querySelector('.pill').hidden));
  check('nothing redraws while hidden', await S(() => new Promise((res) => { let n = 0; const orig = CanvasRenderingContext2D.prototype.fillRect; CanvasRenderingContext2D.prototype.fillRect = function (...a) { n++; return orig.apply(this, a); }; setTimeout(() => { CanvasRenderingContext2D.prototype.fillRect = orig; res(n === 0); }, 500); })));
  await click('.pill');
  check('the FLIP button opens it again', await root$((r) => !r.querySelector('.panel').hidden));
  await click('.close');
  check('× hides everything', await root$((r) => r.querySelector('.panel').hidden && r.querySelector('.pill').hidden));
  await S(() => { /* the toolbar icon sends this */ });
  await root$((r) => { r.querySelector('.pill').hidden = false; });
  await click('.pill');
  await click('.pro-btn');
  check('PRO off goes back to simple', await root$((r) => r.querySelector('.panel').classList.contains('simple')));
  await click('.pro-btn');
});

await section('a11y', async () => {
  const unnamed = await root$((r) => {
    const name = (el) => (el.getAttribute('aria-label') || el.getAttribute('title') || el.textContent || '').trim();
    return [...r.querySelectorAll('button, input, select, canvas:not([aria-hidden]), [role=slider]')].filter((el) => !name(el)).map((el) => el.className);
  });
  check('every control has a name for screen readers', unnamed.length === 0, unnamed.slice(0, 5).join(', '));
  await tab('fx');
  const cap = H.locator('.module[data-mod=delay] .knob').nth(3).locator('.cap');
  check('knobs are sliders with a value', (await cap.getAttribute('role')) === 'slider' && (await cap.getAttribute('aria-valuetext')) !== null);
  await cap.focus();
  const v0 = await st('S.fx.delay.mix');
  await page.keyboard.press('ArrowUp');
  check('arrow key turns a focused knob', (await st('S.fx.delay.mix')) === v0 + 1);
  await page.keyboard.press('End');
  check('End = max', (await st('S.fx.delay.mix')) === 100 && (await cap.getAttribute('aria-valuenow')) === '100');
  await page.keyboard.press('Control+z');
  await wait(100);
  check('…and undo puts it back', (await st('S.fx.delay.mix')) === v0, await st('S.fx.delay.mix'));
  await tab('sample');
  await H.locator('.main-pads .pad').nth(13).focus(); // pad 2
  await page.keyboard.press('Enter');
  check('Enter on a focused pad plays it', (await st('S.editPad')) === 1);
  await setRange('filter', 80);
  check('LCD shows SAVING until the change is stored', (await root$((r) => r.querySelector('.lcd-save').textContent)) === 'SAVING');
  await wait(2500);
  check('…and clears once saved', (await root$((r) => r.querySelector('.lcd-save').textContent)) === '');
  await setRange('filter', 100); await processed();
});

await section('smooth', async () => {
  await tab('fx');
  for (const m of ['sat', 'lofi', 'delay', 'reverb', 'side']) if (!(await st(`S.fx.${m}.on`))) await H.locator(`.fxon[data-mod=${m}]`).click();
  await tab('beat');
  await S(() => { const S = window.__crate; S.loopSample = true; });
  const heap0 = await S(() => performance.memory && performance.memory.usedJSHeapSize);
  let late = 0;
  const lt = await longTasks(async () => {
    await click('.t-play');
    // the scheduler must keep at least 50 ms of audio queued at all times
    late = await S(() => new Promise((res) => { let worst = 1; const id = setInterval(() => { const S = window.__crate; worst = Math.min(worst, S.nextTime - S.ctx.currentTime); }, 10); setTimeout(() => { clearInterval(id); res(worst); }, 8000); }));
    await click('.t-play');
  });
  check('8 s of playback with every FX: no freezes', lt < 60, `longest task ${lt} ms`);
  check('scheduler always stays ahead of the audio', late > 0.04, `least lead ${(late * 1000).toFixed(0)} ms`);
  const heap1 = await S(() => performance.memory && performance.memory.usedJSHeapSize);
  if (heap0) check('memory doesn’t climb while playing', heap1 - heap0 < 30e6, `${((heap1 - heap0) / 1e6).toFixed(1)} MB`);
  await tab('fx'); await click('.fx-reset'); await tab('sample');
});

await section('fallback', async () => {
  const fp = await ctx.newPage();
  const fpErrors = [];
  fp.on('pageerror', (e) => fpErrors.push(e.message));
  await fp.addInitScript(() => {
    if (window.AudioWorklet) AudioWorklet.prototype.addModule = () => Promise.reject(new Error('AudioWorklet blocked'));
  });
  await fp.goto(`http://localhost:${PORT}/tests/fixture.html`);
  await fp.waitForFunction(() => window.__fixtureReady && window.__crate);
  await fp.evaluate(() => document.querySelector('video').play());
  await fp.locator('#crate-sampler-host .pill').click();
  await fp.waitForFunction(() => window.__crate.recorderType !== '', null, { timeout: 10000 });
  const rtype = await fp.evaluate(() => window.__crate.recorderType);
  await fp.waitForTimeout(2500);
  await fp.locator('#crate-sampler-host .grab').click();
  await fp.waitForFunction(() => window.__crate.src && window.__crate.procBuf, null, { timeout: 10000 });
  const len = await fp.evaluate(() => window.__crate.src[0].length / window.__crate.sr);
  check('ScriptProcessor fallback captures when AudioWorklet fails', rtype === 'script' && len > 1.2 && fpErrors.length === 0, `${rtype}, ${len.toFixed(2)}s`);
  await fp.close();
});

await section('regressions', async () => {
  await tab('sample');
  await S(() => {
    const S = window.__crate;
    S.bank = 'A';
    S.levels.on = false;
    S.padParams[0].mode = 'oneshot';
    S.padParams[0].choke = 0;
    S.padParams[0].decay = 100;
    S.padParams[0].release = 0;
    S.markers = [];
    S.live.v.choke[0] = [];
    S.active = true;
  });
  await page.keyboard.down('KeyZ');
  await wait(40);
  await page.keyboard.up('KeyZ');
  await wait(120);
  check('oneshot pad does not cut off on keyup', await S(() => {
    const list = window.__crate.live.v.choke[0] || [];
    return list.length > 0 && list.some((v) => !v.done);
  }));
  await S(() => {
    const S = window.__crate;
    S.patterns.A.events = [{ t: 0, k: 'drum', i: 0, v: 1, take: 1, recAt: 999999 }];
    S.patterns.A.bars = 2;
    S.patterns.A.chops[16] = 2;
  });
  await tab('beat');
  await click('.groove');
  check('GROOVE preserves bar 2 and chop steps', await S(() => {
    const p = window.__crate.patterns.A;
    return p.bars === 2 && p.chops[16] === 2;
  }));
  await click('.t-play');
  await wait(80);
  check('Stop -> Play clears recAt on recorded events', await S(() => {
    const ev = window.__crate.patterns.A.events[0];
    return ev && ev.recAt === undefined;
  }));
  await click('.t-play');
  await S(() => {
    const S = window.__crate;
    S.patterns.A.events = [];
    S.patterns.A.chops[16] = 0;
    S.patterns.A.bars = 1;
  });
  await tab('sample');
});

await section('formats & layout', async () => {
  await tab('disk');
  const setFmt = async (fmt) => {
    await root$((r, f) => { const el = r.querySelector('.efmt'); el.value = f; el.dispatchEvent(new Event('change')); }, fmt);
    await wait(60);
  };
  const decodeCheck = (bytes, mime) => page.evaluate(async ([arr, type]) => {
    const ab = new Uint8Array(arr).buffer;
    const ac = new AudioContext();
    try {
      const buf = await ac.decodeAudioData(ab.slice(0));
      return { ok: true, dur: buf.duration, ch: buf.numberOfChannels, sr: buf.sampleRate };
    } catch (e) {
      return { ok: false, err: e.message, type };
    } finally {
      await ac.close().catch(() => {});
    }
  }, [[...bytes], mime]);

  await setFmt('wav16');
  const f16 = await download('sample', 'sample_16.wav');
  const b16 = fs.readFileSync(f16);
  check('WAV 16-bit header', b16.toString('ascii', 0, 4) === 'RIFF' && b16.toString('ascii', 8, 12) === 'WAVE' && b16.readUInt16LE(20) === 1 && b16.readUInt16LE(34) === 16);

  await setFmt('wav24');
  const f24 = await download('sample', 'sample_24.wav');
  const b24 = fs.readFileSync(f24);
  check('WAV 24-bit header', b24.toString('ascii', 0, 4) === 'RIFF' && b24.toString('ascii', 8, 12) === 'WAVE' && b24.readUInt16LE(20) === 1 && b24.readUInt16LE(34) === 24 && b24.length > b16.length);

  await setFmt('wav32');
  const f32 = await download('sample', 'sample_32.wav');
  const b32 = fs.readFileSync(f32);
  check('WAV 32-bit float header', b32.toString('ascii', 0, 4) === 'RIFF' && b32.toString('ascii', 8, 12) === 'WAVE' && b32.readUInt16LE(20) === 3 && b32.readUInt16LE(34) === 32 && b32.toString('ascii', 38, 42) === 'fact');

  await setFmt('aiff24');
  const faiff = await download('sample', 'sample_24.aiff');
  const baiff = fs.readFileSync(faiff);
  check('AIFF 24-bit header', baiff.toString('ascii', 0, 4) === 'FORM' && baiff.toString('ascii', 8, 12) === 'AIFF' && baiff.toString('ascii', 12, 16) === 'COMM' && baiff.readUInt16BE(26) === 24);

  const srcDur = await st('S.procBuf.duration');
  await setFmt('flac');
  const fflac = await download('sample', 'sample.flac');
  const bflac = fs.readFileSync(fflac);
  const flacDec = await decodeCheck(bflac, 'audio/flac');
  check('FLAC lossless magic, smaller than WAV16 & decodes', bflac.toString('ascii', 0, 4) === 'fLaC' && bflac.length < b16.length && flacDec.ok && near(flacDec.dur, srcDur, 0.02), `${bflac.length}B vs ${b16.length}B, ${flacDec.ok ? flacDec.dur.toFixed(2) + 's' : flacDec.err}`);

  await setFmt('ogg');
  const fogg = await download('sample', 'sample.ogg');
  const bogg = fs.readFileSync(fogg);
  const oggDec = await decodeCheck(bogg, 'audio/ogg');
  check('OGG Opus magic, smaller than WAV16 & decodes', bogg.toString('ascii', 0, 4) === 'OggS' && bogg.includes(Buffer.from('OpusHead')) && bogg.length < b16.length && oggDec.ok && near(oggDec.dur, srcDur, 0.08), `${bogg.length}B vs ${b16.length}B, ${oggDec.ok ? oggDec.dur.toFixed(2) + 's' : oggDec.err}`);

  await setFmt('wav16');
  check('audio export badges revert to .WAV', await root$((r) => [...r.querySelectorAll('.k.exp[data-audio-exp] i')].every((e) => e.textContent === '.WAV')));

  // Expanded Drag-to-DAW chips (pad, stems, keys)
  const dragOf = (id) => root$((r, id) => {
    const b = r.querySelector(`[data-drag="${id}"]`);
    const dt = new DataTransfer();
    const ev = new DragEvent('dragstart', { dataTransfer: dt, bubbles: true, cancelable: true });
    b.dispatchEvent(ev);
    return { prevented: ev.defaultPrevented, url: dt.getData('DownloadURL'), ready: b.classList.contains('ready') };
  }, id);

  await tab('pad');
  await H.locator('[data-drag=editpad]').hover();
  await wait(400);
  const ep = await dragOf('editpad');
  check('PAD page drag chip carries ready WAV', !ep.prevented && ep.ready && /^audio\/wav:.+\.wav:blob:/.test(ep.url), ep.url.slice(0, 50));

  await tab('stems');
  if (!(await st('S.stems.result'))) { await click('.split'); await until('!S.stems.busy && S.stems.result', 30000); }
  await wait(150);
  await H.locator('[data-drag=stem-drums]').hover();
  await wait(400);
  const sd = await dragOf('stem-drums');
  check('STEMS page drag chip carries ready stem WAV', !sd.prevented && sd.ready && /^audio\/wav:.+_drums\.wav:blob:/.test(sd.url), sd.url.slice(0, 50));

  await tab('keys');
  if (!(await st('S.keys.result'))) { await click('.gen'); await until('S.keys.result', 10000); }
  await H.locator('[data-drag=k-midi]').hover();
  await wait(300);
  const km = await dragOf('k-midi');
  check('KEYS page MIDI drag chip carries ready .mid', !km.prevented && km.ready && /^audio\/midi:.+\.mid:blob:/.test(km.url), km.url.slice(0, 50));

  // Tab scroll reset & single-line compact rows
  await tab('sample');
  await root$((r) => { r.querySelector('.panel').scrollTop = 300; });
  await tab('beat');
  check('switching tabs scrolls panel to top', await root$((r) => r.querySelector('.panel').scrollTop === 0));

  const oneLine = (sel) => root$((r, s) => {
    const row = r.querySelector(s);
    if (!row) return { ok: false, reason: 'missing' };
    const kids = [...row.children].filter((el) => el.offsetParent && !el.classList.contains('grow'));
    if (!kids.length) return { ok: false, reason: 'empty' };
    const ys = kids.map((el) => { const rc = el.getBoundingClientRect(); return rc.top + rc.height / 2; });
    const spread = Math.max(...ys) - Math.min(...ys);
    return { ok: spread <= 8, spread: Math.round(spread) };
  }, sel);

  await tab('sample');
  const sRow2 = await oneLine('.page[data-page=sample] .row.compact');
  const sPerf = await oneLine('.col-pads .row.perform.pro.compact');
  check('SAMPLE row 2 (PREVIEW..UNDO) fits on one line', sRow2.ok, `spread ${sRow2.spread}px`);
  check('SAMPLE perform row (A..TUNE) fits on one line', sPerf.ok, `spread ${sPerf.spread}px`);

  await tab('beat');
  const bKits = await oneLine('.page[data-page=beat] .kits');
  const bPat = await oneLine('.page[data-page=beat] .pat-row');
  check('BEAT kits row fits on one line', bKits.ok, `spread ${bKits.spread}px`);
  check('BEAT pattern row fits on one line', bPat.ok, `spread ${bPat.spread}px`);
  await tab('sample');
});

await section('mpc ux & latency', async () => {
  await tab('sample');
  await click('.chop-8');
  await wait(80);
  await S(() => { window.__crate.active = true; window.__crate.bank = 'A'; window.__crate.levels.on = false; window.__crate.nr.on = false; });

  // 1. Zero-latency synchronous pad trigger on keyclick and mouseclick
  const lat = await root$((r) => {
    const S = window.__crate;
    const orig = AudioBufferSourceNode.prototype.start;
    const hits = [];
    AudioBufferSourceNode.prototype.start = function (when = 0, ...rest) {
      hits.push({ dt: when - S.ctx.currentTime, sync: true });
      return orig.call(this, when, ...rest);
    };
    try {
      window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyZ', bubbles: true, cancelable: true }));
      const afterKey = hits.length;
      window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyZ', bubbles: true, cancelable: true }));
      const pad2 = r.querySelectorAll('.main-pads .pad')[13];
      pad2.dispatchEvent(new PointerEvent('pointerdown', { button: 0, bubbles: true, cancelable: true }));
      const afterClick = hits.length;
      pad2.dispatchEvent(new PointerEvent('pointerup', { button: 0, bubbles: true, cancelable: true }));
      return { afterKey, afterClick, maxDt: Math.max(...hits.map((h) => h.dt)) };
    } finally {
      AudioBufferSourceNode.prototype.start = orig;
    }
  });
  check('keyclick & mouseclick trigger pads synchronously with 0ms lookahead', lat.afterKey === 1 && lat.afterClick === 2 && lat.maxDt <= 0.001, JSON.stringify(lat));

  // 2. Toggleable Wide 2-column MPC mode
  await click('.wide-btn');
  await wait(120);
  const wideBox = await root$((r) => {
    const p = r.querySelector('.panel').getBoundingClientRect();
    const m = r.querySelector('.col-main').getBoundingClientRect();
    const d = r.querySelector('.col-pads').getBoundingClientRect();
    return { w: Math.round(p.width), sideBySide: d.left >= m.right - 2 && d.height > 100 };
  });
  check('WIDE mode opens 2-column MPC layout (pads docked on right)', wideBox.w > 800 && wideBox.sideBySide, JSON.stringify(wideBox));
  await tab('beat');
  check('WIDE mode keeps 4×4 pads visible on BEAT tab', await root$((r) => !!r.querySelector('.main-pads').offsetParent));
  await click('.wide-btn');
  await wait(80);
  check('narrow mode hides pads on BEAT tab', await root$((r) => !r.querySelector('.main-pads').offsetParent));
  await tab('sample');

  // 3. Fine chop nudging (ArrowLeft / ArrowRight, Shift coarse, Alt end edge)
  await click('.chop-8');
  await wait(100);
  await S(() => { window.__crate.editPad = 1; window.__crate.active = true; });
  const m0 = await st('S.markers[0]');
  const m1 = await st('S.markers[1]');
  await page.keyboard.press('ArrowRight');
  const m0Right = await st('S.markers[0]');
  await page.keyboard.press('Shift+ArrowLeft');
  const m0ShiftLeft = await st('S.markers[0]');
  await page.keyboard.press('Alt+ArrowRight');
  const m1Right = await st('S.markers[1]');
  check('←/→ nudges active chop start, Shift nudges further, Alt nudges end', m0Right > m0 && m0ShiftLeft < m0 && m1Right > m1, `${m0.toFixed(4)} → ${m0Right.toFixed(4)} → ${m0ShiftLeft.toFixed(4)}`);

  // 4. Local audio file drop onto the green LCD
  const prevName = await st('S.name');
  const wavPath = await download('sample', 'drop_test.wav');
  const wavBytes = [...fs.readFileSync(wavPath)];
  await root$((r, bytes) => {
    const dt = new DataTransfer();
    dt.items.add(new File([new Uint8Array(bytes)], 'My_Local_Loop.wav', { type: 'audio/wav' }));
    r.querySelector('.lcd-screen').dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
  }, wavBytes);
  await until("S.name === 'My_Local_Loop' && S.procBuf && !S.busy", 10000);
  check('dropping local WAV onto LCD loads it as the sample', (await st("S.name === 'My_Local_Loop'")) && prevName !== 'My_Local_Loop');
  await click('.undo');
  await processed();

  // 5. PRO MIDI Chromatic Keyboard mode + Pitch Bend
  await tab('midi');
  if (!(await st('S.midi.direct'))) { await click('.midi-connect'); await wait(80); }
  await H.locator('.mmode[data-mmode=chromatic]').click();
  await S(() => { window.__crate.editPad = 0; window.__crate.padParams[0].mode = 'gate'; });
  await midi([0x90, 67, 100]); // G3 = +7 semitones above C3 (60)
  const chromaHit = await st('S.held.get("n67") && S.held.get("n67").lvl');
  await midi([0xe0, 0x00, 0x7f]); // pitch bend up near +1.0
  const bend = await st('S.midi.pitchBend');
  await midi([0xe0, 0x00, 0x40]); // center
  await midi([0x80, 67, 0]);
  check('PRO MIDI Chromatic plays selected pad pitched + pitch bends', chromaHit && chromaHit.p === 'tune' && chromaHit.x === 7 && bend > 0.9, `${JSON.stringify(chromaHit)}, bend=${bend.toFixed(2)}`);
  await H.locator('.mmode[data-mmode=pads]').click();
  await S(() => { window.__crate.padParams[0].mode = 'oneshot'; });
  await tab('sample');
});

await section('mpc 2000 features', async () => {
  await tab('sample');
  await click('.chop-8');
  await wait(80);
  await S(() => { window.__crate.active = true; window.__crate.bank = 'A'; window.__crate.levels.on = false; window.__crate.nr.on = false; });

  // 1. FULL LEVEL locks soft Shift+pad hit to vel=1
  await click('.full-lv');
  await S(() => { window.__crate.padParams[0].mode = 'gate'; });
  await page.keyboard.down('Shift');
  await page.keyboard.down('KeyZ');
  const flVel = await st('S.held.get("kKeyZ") && S.held.get("kKeyZ").vel');
  await page.keyboard.up('KeyZ');
  await page.keyboard.up('Shift');
  await click('.full-lv');
  check('FULL LVL locks Shift+pad hit to 100% velocity', flVel === 1, String(flVel));

  // 2. Note Variation slider modulates live pad hits
  await root$((r) => { const s = r.querySelector('.nv-p'); s.value = 'tune'; s.dispatchEvent(new Event('change')); });
  await root$((r) => { const sl = r.querySelector('.nv-val'); sl.value = '50'; sl.dispatchEvent(new Event('input')); });
  await page.keyboard.down('KeyZ');
  const nvLvl = await st('S.held.get("kKeyZ") && S.held.get("kKeyZ").lvl');
  await page.keyboard.up('KeyZ');
  await root$((r) => { const s = r.querySelector('.nv-p'); s.value = 'off'; s.dispatchEvent(new Event('change')); });
  await S(() => { window.__crate.padParams[0].mode = 'oneshot'; });
  check('Note Variation slider applies live tune delta (+6 st)', nvLvl && nvLvl.p === 'tune' && nvLvl.x === 6 && nvLvl.rel === true, JSON.stringify(nvLvl));

  // 3. Normalize Sample scales quiet audio to ~-0.5 dB and is undoable
  const peakOf = () => S(() => {
    const ch = window.__crate.src[0];
    let m = 0; for (let i = 0; i < ch.length; i++) { const v = Math.abs(ch[i]); if (v > m) m = v; }
    return m;
  });
  await S(() => {
    const S = window.__crate;
    S.src = S.src.map((c) => c.map((v) => v * 0.12));
    S.sel = [0, 1]; S.srcVer++;
  });
  const quietPeak = await peakOf();
  await click('.norm');
  await processed();
  const normPeak = await peakOf();
  await click('.undo');
  await processed();
  const undoPeak = await peakOf();
  check('NORM boosts quiet sample to -0.5 dB & UNDO restores it', quietPeak < 0.2 && near(normPeak, 0.944, 0.02) && near(undoPeak, quietPeak, 0.01), `${quietPeak.toFixed(3)} → ${normPeak.toFixed(3)} → ${undoPeak.toFixed(3)}`);

  // 4. Loop Crossfade + Simultaneous Play (Pad Layering, including circular guard)
  await click('.chop-8');
  await wait(80);
  const xfAndLayer = await root$(() => {
    const S = window.__crate;
    S.padParams[0].mode = 'loop';
    S.padParams[0].loopXfade = 50; // 50 ms
    S.padParams[0].layer = 2; // layer pad 2
    S.padParams[1].layer = 1; // circular back to pad 1: must NOT recurse!
    const started = [];
    const orig = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (when = 0, ...rest) {
      started.push({ loop: this.loop, dur: this.buffer ? this.buffer.duration : 0, when });
      return orig.call(this, when, ...rest);
    };
    try {
      window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyZ', bubbles: true, cancelable: true }));
      window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyZ', bubbles: true, cancelable: true }));
      const rawChopDur = S.markers[0] * S.procBuf.duration;
      return { count: started.length, loop0: started[0]?.loop, xfShortened: started[0]?.dur < rawChopDur - 0.01, sameTime: started.length === 2 && Math.abs(started[0].when - started[1].when) < 0.001 };
    } finally {
      AudioBufferSourceNode.prototype.start = orig;
      S.padParams[0].mode = 'oneshot'; S.padParams[0].loopXfade = 0; S.padParams[0].layer = 0; S.padParams[1].layer = 0;
    }
  });
  check('Loop XFADE builds seamless loop & LAYER stacks pads without recursion', xfAndLayer.count === 2 && xfAndLayer.loop0 && xfAndLayer.xfShortened && xfAndLayer.sameTime, JSON.stringify(xfAndLayer));

  // 5. 1-Bar Count-In before Recording
  await tab('beat');
  await click('.t-cnt');
  await click('.t-rec');
  await click('.t-play');
  await wait(90);
  const cntLead = await st('S.nextTime - S.ctx.currentTime');
  const cntTxt = await root$((r) => r.querySelector('.t-pos').textContent);
  await click('.t-play');
  await click('.t-rec');
  await click('.t-cnt');
  check('1-bar COUNT-IN schedules 4-beat lead-in before recording', cntLead > 1.5 && /^CNT [1-4]$/.test(cntTxt), `${cntLead.toFixed(2)}s, ${cntTxt}`);

  // 6. Real-Time Hold Erase (ERASE + Pad wipes hits while playing)
  await S(() => {
    const S = window.__crate;
    S.bpm = 180;
    S.patterns.A.bars = 1;
    S.patterns.A.rows.kick.fill(2, 0, 16);
    S.bank = 'B';
    S.active = true;
  });
  await click('.t-play');
  await root$((r) => r.querySelector('.hold-erase').dispatchEvent(new PointerEvent('pointerdown', { button: 0, bubbles: true })));
  await page.keyboard.down('KeyZ'); // Bank B pad 1 = Kick
  await wait(550);
  await page.keyboard.up('KeyZ');
  await root$((r) => r.querySelector('.hold-erase').dispatchEvent(new PointerEvent('pointerup', { button: 0, bubbles: true })));
  await click('.t-play');
  const leftKicks = await st('S.patterns.A.rows.kick.slice(0, 16).filter(Boolean).length');
  await S(() => { window.__crate.bpm = 90; window.__crate.bank = 'A'; });
  check('HOLD ERASE + pad wipes kick steps in real time', leftKicks < 16, `${16 - leftKicks} steps erased`);

  // 7. YouTube Timestamp Bookmarks (+ MARK, jump, right-click delete)
  await tab('sample');
  await S(() => { const v = document.querySelector('video'); v.currentTime = 1.8; });
  await click('.mark-add');
  await wait(50);
  const markCount1 = await root$((r) => r.querySelectorAll('.mark-chip').length);
  await S(() => { document.querySelector('video').currentTime = 0.2; });
  await H.locator('.mark-chip').first().click();
  await wait(50);
  const jumpedT = await S(() => document.querySelector('video').currentTime);
  await H.locator('.mark-chip').first().click({ button: 'right' });
  await wait(50);
  const markCount2 = await root$((r) => r.querySelectorAll('.mark-chip').length);
  check('YouTube timestamp bookmarks add, seek video, and right-click remove', markCount1 === 1 && near(jumpedT, 1.8, 0.35) && markCount2 === 0, `t=${jumpedT.toFixed(2)}s`);

  // 8. Smart 2-Bar Auto-Grab (with manual TAP preserved)
  await S(() => document.querySelector('video').play());
  await wait(2400);
  await click('.auto-2b');
  await processed();
  const ag = await st('{ bars: S.loopBars, bpm: S.bpm, sel: S.sel, hasTap: true }');
  const tapVisible = await root$((r) => !!r.querySelector('.t-tap').offsetParent);
  check('Smart 2B auto-grab frames a 2-bar loop & keeps manual TAP', ag.bars === 2 && ag.bpm >= 50 && ag.bpm <= 200 && ag.sel[1] > ag.sel[0] && tapVisible, `${ag.bpm} BPM, sel ${ag.sel.map((x) => x.toFixed(2)).join('..')}`);
  await S(() => document.querySelector('video').pause());

  // 9. Sample RESET, live CLR REC (N) counter, CLICK volume & metronome division (1/4, 1/8, 1/2)
  await tab('sample');
  await S(() => { const S = window.__crate; S.pitch = -5; S.filter = 50; S.reverse = true; S.patterns.A.events = []; });
  await click('.sreset');
  await processed();
  check('SAMPLE RESET resets pitch, filter, reverse & selection', await st('S.pitch === 0 && S.filter === 100 && !S.reverse && S.sel[0] === 0 && S.sel[1] === 1'));
  await click('.t-rec'); await click('.t-play'); await wait(80);
  await page.keyboard.down('KeyZ'); await wait(60); await page.keyboard.up('KeyZ');
  await page.keyboard.down('KeyX'); await wait(60); await page.keyboard.up('KeyX');
  await click('.t-play'); await click('.t-rec');
  const crBefore = await root$((r) => ({ txt: r.querySelector('.clr-rec').textContent, hi: r.querySelector('.clr-rec').classList.contains('has-rec') }));
  await click('.clr-rec');
  const crAfter = await root$((r) => ({ txt: r.querySelector('.clr-rec').textContent, hi: r.querySelector('.clr-rec').classList.contains('has-rec') }));
  check('PAD DECK CLR REC shows live hit count and clears recorded hits', /^CLR REC \(\d+\)$/.test(crBefore.txt) && crBefore.hi && crAfter.txt === 'CLR REC' && !crAfter.hi && (await st('S.patterns.A.events.length')) === 0, `${crBefore.txt} → ${crAfter.txt}`);
  await tab('beat');
  await setRange('cvol', 1.4);
  check('CLICK volume slider updates metronome level', near(await st('S.clickVol'), 1.4, 0.02));
  await setRange('cvol', 1.0);
  await root$((r) => { const s = r.querySelector('.t-crate'); s.value = '2'; s.dispatchEvent(new Event('change')); });
  const rate8 = await st('S.clickRate');
  await root$((r) => { const s = r.querySelector('.t-crate'); s.value = '4'; s.dispatchEvent(new Event('change')); });
  check('Metronome note division selector switches between 1/4, 1/8 & 1/2', rate8 === 2 && (await st('S.clickRate')) === 4, `1/8=${rate8}, 1/4=${await st('S.clickRate')}`);
  await tab('sample');

  // 10. Live REC PADS audio recording: zero metronome bleed, draggable WAV chip & CLEAR
  await click('.chop-8');
  await wait(450); // let any previous drum tail decay cleanly before silence-bleed check
  // First verify metronome alone does NOT bleed into REC PADS at all
  await click('.t-click'); // turn on 1/4 metronome while stopped
  await click('.pad-rec');
  await wait(550); // let woodblock click fire while no pads are played
  await click('.pad-rec');
  const bleedInfo = await st('S.padRec.buf ? { dur: S.padRec.buf.duration, pk: Math.max(...S.padRec.ch[0].map(Math.abs)) } : null');
  check('Metronome click has zero bleed into REC PADS audio', !bleedInfo, JSON.stringify(bleedInfo));
  // Now record real pad hits with metronome ticking
  await click('.pad-rec');
  await wait(120);
  await page.keyboard.down('KeyZ'); await wait(220); await page.keyboard.up('KeyZ');
  await page.keyboard.down('KeyX'); await wait(220); await page.keyboard.up('KeyX');
  await wait(120);
  await click('.pad-rec'); // stop recording
  await click('.t-click'); // turn metronome back off
  await wait(80);
  const prDur = await st('S.padRec.buf ? S.padRec.buf.duration : 0');
  await H.locator('[data-drag=padrec]').hover();
  await H.locator('[data-drag=padrec].ready').waitFor({ timeout: 10000 });
  const prDrag = await root$((r) => {
    const b = r.querySelector('[data-drag=padrec]');
    const dt = new DataTransfer();
    const ev = new DragEvent('dragstart', { dataTransfer: dt, bubbles: true, cancelable: true });
    b.dispatchEvent(ev);
    return { prevented: ev.defaultPrevented, url: dt.getData('DownloadURL') };
  });
  const rPadRec = await root$((r) => {
    const row = r.querySelector('.col-pads .padrec-row');
    const kids = [...row.children].filter((el) => el.offsetParent && !el.classList.contains('grow'));
    const ys = kids.map((el) => { const rc = el.getBoundingClientRect(); return rc.top + rc.height / 2; });
    return { ok: Math.max(...ys) - Math.min(...ys) <= 8, spread: Math.round(Math.max(...ys) - Math.min(...ys)) };
  });
  await click('.pad-rec-clr');
  const prCleared = await st('!S.padRec.buf && !S.padRec.ch');
  check('REC PADS records live pad audio into draggable WAV chip & CLEAR wipes it', prDur > 0.15 && !prDrag.prevented && /^audio\/wav:.+_pads_\d+bpm\.wav:blob:/.test(prDrag.url) && prCleared, `dur=${prDur.toFixed(2)}s`);

  // 11. New compact rows stay single-line
  const oneLine2 = (sel) => root$((r, s) => {
    const row = r.querySelector(s);
    const kids = [...row.children].filter((el) => el.offsetParent && !el.classList.contains('grow'));
    const ys = kids.map((el) => { const rc = el.getBoundingClientRect(); return rc.top + rc.height / 2; });
    return { ok: Math.max(...ys) - Math.min(...ys) <= 8, spread: Math.round(Math.max(...ys) - Math.min(...ys)) };
  }, sel);
  const rTrans = await oneLine2('.transport');
  const rCap = await oneLine2('.page[data-page=sample] .row.compact');
  const rNr = await oneLine2('.col-pads .row.perform.pro.compact:nth-of-type(2)');
  const rNv = await oneLine2('.col-pads .nv-row');
  const rChop = await oneLine2('.col-pads .chop-row');
  check('new SAMPLE, TRANSPORT & PAD DECK rows fit cleanly on one line', rTrans.ok && rCap.ok && rNr.ok && rNv.ok && rChop.ok && rPadRec.ok, `tr:${rTrans.spread} cap:${rCap.spread} nr:${rNr.spread} nv:${rNv.spread} chop:${rChop.spread} rec:${rPadRec.spread}`);
});

await section('errors', async () => {
  check('no page errors in the whole run', errors.length === 0, errors.slice(0, 4).join(' | '));
});

await browser.close().catch(() => {});
server.close();
server.closeAllConnections?.();
console.log(`\n${passed} passed, ${failed} failed`);
if (failures.length) console.log('Failed:\n - ' + failures.join('\n - '));
process.exit(failed ? 1 : 0);
