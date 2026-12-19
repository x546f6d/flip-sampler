import { renderLane } from './lanes';
import { DR, ROWS, SWING_CYCLE } from '../config';
import { S, curPat } from '../state';
import { resumeAudio } from '../engine';
import { playBuf } from '../voices';
import { audible, patSteps, songOn } from '../sequencer';
import { toggleMute } from '../live';
import { loadKit } from '../kit';
import { loadKitFiles, replaceRow } from '../custom-kit';
import { changed } from '../projects';
import { $, $$, LED } from './panel';
import { renderPads } from './pads';

let gridEl;
const cells = {};
let colCells;
const labelEls = [];
const swEls: Record<string, HTMLElement> = {};
export function renderMutes() {
  $$('.mb').forEach((b) => b.classList.toggle('on', !!S.mute[b.dataset.track]));
  $$('.sb').forEach((b) => b.classList.toggle('on', !!S.solo[b.dataset.track]));
  labelEls.forEach((l, i) => l.classList.toggle('dim', !audible(ROWS[i])));
  $('.chops-lab').classList.toggle('dim', !audible('chops'));
  if (S.bank === 'C') renderPads();
}
let recSet = new Set();
function renderCell(r, s) {
  const pat = curPat();
  const step = S.gridPage * 16 + s;
  const c = cells[r][s];
  const v = r === 'chops' ? pat.chops[step] : pat.rows[r][step];
  c.classList.toggle('on', r === 'chops' ? v > 0 : v === 2);
  c.classList.toggle('ghost', r !== 'chops' && v === 1);
  c.classList.toggle('recd', recSet.has(`${r}:${step}`));
  if (r === 'chops') c.textContent = v ? v : '';
  c.disabled = step >= patSteps(pat);
  const what = r === 'chops' ? (v ? `pad ${v}` : 'off') : v === 2 ? 'hit' : v === 1 ? 'ghost' : 'off';
  c.setAttribute('aria-label', `${r === 'chops' ? 'Chops' : S.labels[ROWS.indexOf(r)] || r} step ${step + 1}: ${what}`);
}
function renderSwing() {
  const pat = curPat();
  Object.entries(swEls).forEach(([r, el]) => {
    const v = pat.swing[r];
    el.textContent = v != null ? v : 'G';
    el.classList.toggle('g', v == null);
  });
}
export function renderGrid() {
  const pat = curPat();
  recSet = new Set(pat.events.map((e) => `${e.k === 'drum' ? ROWS[e.i] : 'chops'}:${Math.floor(e.t + 1e-6)}`));
  [...ROWS, 'chops'].forEach((r) => { for (let s = 0; s < 16; s++) renderCell(r, s); });
  renderSwing();
  $$('.pageb').forEach((b) => { const p = +b.dataset.page; b.disabled = p >= pat.bars; b.classList.toggle('sel', p === S.gridPage); });
  $('.pages').hidden = pat.bars < 2;
  const cr = $('.clr-rec');
  if (cr) {
    const n = pat.events.length;
    cr.textContent = n ? `CLR REC (${n})` : 'CLR REC';
    cr.classList.toggle('has-rec', n > 0);
  }
  renderLane();
}
export function renderGridLabels() { labelEls.forEach((l, i) => (l.textContent = (S.labels[i] || '').toUpperCase())); renderLane(); }
export function renderPatButtons() {
  $$('.patb').forEach((b) => {
    b.classList.toggle('sel', b.dataset.pat === S.cur);
    b.classList.toggle('on', S.playing && b.dataset.pat === (S.queued || S.playLetter));
    b.classList.toggle('blink', !!S.queued && b.dataset.pat === S.queued);
  });
  $$('.barsb').forEach((b) => b.classList.toggle('sel', +b.dataset.bars === curPat().bars));
}
export function renderSong() {
  const el = $('.song-strip');
  el.innerHTML = S.song.chain.length ? S.song.chain.map((p, i) => `<span data-i="${i}">${p}</span>`).join('') : 'ADD PATTERNS BELOW';
  $('.t-song').classList.toggle('on', S.song.on);
}
let lastHi = -1;
let lastPlayPage = -1;
export function showPosition(L, gpos) {
  if (lastHi >= 0) colCells[lastHi].forEach((c) => c.classList.remove('now'));
  lastHi = -1;
  if (!L) {
    lastPlayPage = -1;
    $('.t-pos').textContent = `${S.cur} 1.1`;
    $('.lcd-pos').textContent = songOn() ? 'SONG' : `PAT ${S.cur}`;
    $$('.song-strip span').forEach((sp) => sp.classList.remove('now'));
    $$('.chord-strip span').forEach((sp) => sp.classList.remove('now'));
    return;
  }
  const page = Math.floor(L.local / 16);
  if (L.letter === S.cur) {
    if (page !== S.gridPage && page !== lastPlayPage && curPat().bars > 1) { S.gridPage = page; renderGrid(); }
    lastPlayPage = page;
    if (page === S.gridPage) { lastHi = L.local % 16; colCells[lastHi].forEach((c) => c.classList.add('now')); }
  }
  const posTxt = `${L.letter} ${page + 1}.${Math.floor((L.local % 16) / 4) + 1}`;
  $('.t-pos').textContent = posTxt;
  $('.lcd-pos').textContent = songOn() ? `SONG ${L.idx + 1}/${S.song.chain.length} ${posTxt}` : `PAT ${posTxt}`;
  $$('.song-strip span').forEach((sp) => sp.classList.toggle('now', +sp.dataset.i === L.idx));
  const R = S.keys.result;
  if (R) {
    const bar = Math.floor(gpos / 16);
    const slot = Math.floor((((bar % R.bars) * 16 + (gpos % 16)) / 4) / R.slotBeats);
    $$('.chord-strip span').forEach((sp, i) => sp.classList.toggle('now', i === slot));
  }
}
let kitsEl;
export function renderKitChips() {
  kitsEl.innerHTML = '';
  Object.keys(DR.KITS).forEach((id) => {
    const b = document.createElement('button');
    b.className = 'k sm kit' + (S.kitId === id ? ' on' : '');
    b.innerHTML = `${LED}${DR.KITS[id].name.toUpperCase()}`;
    b.addEventListener('click', async () => { await resumeAudio(); loadKit(id); });
    kitsEl.appendChild(b);
  });
  if (S.kitId === 'custom') {
    const b = document.createElement('button');
    b.className = 'k sm kit on';
    b.innerHTML = `${LED}CUSTOM`;
    kitsEl.appendChild(b);
  }
  const add = document.createElement('button');
  add.className = 'k sm kit add';
  add.textContent = '+ YOUR SOUNDS';
  add.title = 'Load WAV/MP3 one-shots (e.g. a free drum pack). Names with kick / snare / hat / open / clap / shaker go to the right row.';
  add.addEventListener('click', () => $('.kit-file').click());
  kitsEl.appendChild(add);
}

export function initUiGrid() {

  // ---------------- sequencer grid
  gridEl = $('.grid');
  colCells = Array.from({ length: 16 }, () => []);
  [...ROWS, 'chops'].forEach((r, ri) => {
    const lab = document.createElement('button');
    lab.className = 'lab' + (r === 'chops' ? ' chops-lab' : '');
    lab.textContent = r === 'chops' ? 'CHOPS' : '';
    if (r !== 'chops') {
      labelEls.push(lab);
      lab.addEventListener('click', () => {
        if (S.ctx && S.ctx.state === 'running' && S.kitBuffers[ri]) {
          playBuf(S.ctx, S.kitBuffers[ri], S.mix.drumBus, S.ctx.currentTime);
          return;
        }
        resumeAudio().then(async () => {
          if (!S.kitBuffers.length) S.kitBuffers = await DR.loadKit(S.ctx, S.kitId === 'custom' ? 'boombap' : S.kitId);
          if (S.kitBuffers[ri]) playBuf(S.ctx, S.kitBuffers[ri], S.mix.drumBus, S.ctx.currentTime);
        });
      });
      lab.addEventListener('dragover', (e) => { e.preventDefault(); lab.classList.add('drop'); });
      lab.addEventListener('dragleave', () => lab.classList.remove('drop'));
      lab.addEventListener('drop', (e) => { e.preventDefault(); lab.classList.remove('drop'); if (e.dataTransfer.files[0]) replaceRow(ri, e.dataTransfer.files[0]); });
      lab.title = 'Click to hear · drop a WAV here to replace';
    } else lab.title = 'Pick a pad below, then click steps';
    gridEl.appendChild(lab);
    cells[r] = [];
    for (let s = 0; s < 16; s++) {
      const c = document.createElement('button');
      c.className = 'cell' + (s % 4 === 0 ? ' beat' : '') + (r === 'chops' ? ' chopc' : '');
      c.addEventListener('click', () => {
        const pat = curPat();
        const step = S.gridPage * 16 + s;
        if (r === 'chops') {
          pat.chops[step] = pat.chops[step] === S.editPad + 1 ? 0 : S.editPad + 1;
        } else {
          const v = pat.rows[r][step];
          pat.rows[r][step] = v === 0 ? 2 : v === 2 ? 1 : 0;
          if (pat.rows[r][step] && !S.playing && S.ctx && S.kitBuffers[ri]) playBuf(S.ctx, S.kitBuffers[ri], S.mix.drumBus, S.ctx.currentTime + 0.005, pat.rows[r][step] === 2 ? 1 : 0.42);
        }
        S.patternEdited = true;
        renderCell(r, s); if (r === S.laneTrack) renderLane(); changed();
      });
      cells[r].push(c);
      colCells[s].push(c);
      gridEl.appendChild(c);
    }
    const sw = document.createElement('button');
    sw.className = 'sw' + (r === 'chops' ? ' chops-sw' : '');
    sw.title = 'Swing for this track (click to change, G = global)';
    sw.addEventListener('click', () => {
      const pat = curPat();
      const cur = pat.swing[r] != null ? pat.swing[r] : null;
      const next = SWING_CYCLE[(SWING_CYCLE.indexOf(cur) + 1) % SWING_CYCLE.length];
      if (next == null) delete pat.swing[r]; else pat.swing[r] = next;
      renderSwing(); changed();
    });
    swEls[r] = sw;
    gridEl.appendChild(sw);
    ['m', 's'].forEach((kind) => {
      const b = document.createElement('button');
      b.className = `${kind}b${r === 'chops' ? ' chops-sw' : ''}`;
      b.dataset.track = r;
      b.dataset.learn = `${kind === 'm' ? 'mute' : 'solo'}.${r}`;
      b.textContent = kind.toUpperCase();
      b.title = kind === 'm' ? 'Mute this track' : 'Solo this track';
      b.addEventListener('click', () => toggleMute(r, kind === 's'));
      gridEl.appendChild(b);
    });
  });

  kitsEl = $('.kits');
  $('.kit-file').addEventListener('change', (e) => { loadKitFiles(e.target.files); e.target.value = ''; });
  gridEl.addEventListener('dragover', (e) => e.preventDefault());
  gridEl.addEventListener('drop', (e) => { if (e.defaultPrevented) return; e.preventDefault(); if (e.dataTransfer.files.length) loadKitFiles(e.dataTransfer.files); });
}
