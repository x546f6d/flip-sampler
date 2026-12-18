import { DR, KEYS } from '../config';
import { S } from '../state';
import { currentKey } from '../keys';
import { $, $$, escapeHtml } from './panel';

// ---------------- keys page
export function renderChordStrip() {
  const R = S.keys.result;
  const el = $('.chord-strip');
  if (!R) { el.textContent = 'PRESS GENERATE'; return; }
  el.innerHTML = R.chords.map((c) => `<span>${escapeHtml(c.name)}</span>`).join('');
}
export function updateKeyDisplay() {
  const A = S.keys.analysis;
  const k = currentKey();
  const cents = Math.round((A ? A.tune : S.keys.tune) * 100);
  const known = A || S.keys.keyOverride !== 'auto' || S.keys.savedKey;
  $('.lcd-key').textContent = known ? `KEY ${KEYS.NOTE[k.tonic]}${k.mode === 'major' ? '' : 'm'}${Math.abs(cents) > 4 ? ` ${cents > 0 ? '+' : ''}${cents}C` : ''}` : 'KEY --';
  $('.key-sel').options[0].textContent = A ? `AUTO (${KEYS.NOTE[A.key.tonic]} ${A.key.mode === 'major' ? 'MAJ' : 'MIN'})` : 'AUTO';
}
export function syncKeysControls() {
  const k = S.keys;
  $('.key-sel').value = k.keyOverride;
  $('.style-sel').value = k.style;
  $('.style-sel').options[0].textContent = `KIT (${DR.KITS[S.kitId === 'custom' ? 'boombap' : S.kitId].name.toUpperCase()})`;
  $('.kbars').value = String(k.bars);
  $$('.src').forEach((b) => b.classList.toggle('on', b.dataset.src === k.source));
  $$('.lay').forEach((b) => b.classList.toggle('on', !!k.layers[b.dataset.lay]));
  $$('.snd').forEach((s) => (s.value = k.sounds[s.dataset.part] || 'auto'));
}
