import { DR, KEYS } from './config';
import { S } from './state';
import { resumeAudio } from './engine';
import { changed } from './projects';
import { renderChordStrip, updateKeyDisplay } from './ui/keys';
import { toast } from './ui/updaters';

// ================================================================ keys (chords / melody / bass)
export function analyzeKeys() {
  if (!S.procBuf) return null;
  if (S.keys.analysisFor !== S.procBuf) {
    S.keys.analysis = KEYS.analyze(S.procBuf);
    S.keys.analysisFor = S.procBuf;
    S.keys.tune = S.keys.analysis.tune;
    updateKeyDisplay();
  }
  return S.keys.analysis;
}
export function currentKey() {
  const o = S.keys.keyOverride;
  if (o !== 'auto') { const [t, m] = o.split(':'); return { tonic: +t, mode: m }; }
  const A = S.keys.analysis;
  return A ? { tonic: A.key.tonic, mode: A.key.mode } : (S.keys.savedKey || { tonic: 9, mode: 'minor' });
}
export const keysStyle = () => (S.keys.style !== 'auto' ? S.keys.style : (S.kitId === 'custom' ? 'boombap' : S.kitId));
export const keysSound = (part) => {
  if (part === 'bass') return 'bass';
  const R = S.keys.result;
  const s = S.keys.sounds[part];
  return s && s !== 'auto' ? s : (R ? R.sounds[part] : 'keys');
};
export function indexKeys(R) {
  R.byStep = {};
  R.events.forEach((e) => {
    const st = Math.floor(e.t * 4 + 1e-6);
    e.frac = e.t * 4 - st;
    (R.byStep[st] = R.byStep[st] || []).push(e);
  });
  return R;
}
export async function generateKeys() {
  await resumeAudio();
  const A = analyzeKeys();
  const source = S.keys.source === 'sample' && A ? 'sample' : 'key';
  S.keys.seed = (Math.random() * 1e9) | 0;
  S.keys.result = KEYS.generate({ style: keysStyle(), key: currentKey(), bars: S.keys.bars, seed: S.keys.seed, source, analysis: A, bpm: S.bpm });
  S.keys.savedKey = currentKey();
  renderChordStrip(); updateKeyDisplay(); changed();
  toast(`${DR.KITS[keysStyle()].name} part in ${KEYS.keyName(currentKey())}${source === 'sample' ? ', following your sample’s chords' : ''}. Press PLAY.`);
}
