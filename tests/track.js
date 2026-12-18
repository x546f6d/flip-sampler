// Build a 4-bar test track (stereo chords, bass, centred melody, kick + snare) and play it in the <video>.
(async () => {
  const sr = 44100, beat = 60 / 90, dur = beat * 16;
  const oc = new OfflineAudioContext(2, Math.ceil(sr * dur), sr);
  const mt = (m) => 440 * Math.pow(2, (m - 69) / 12);
  [[57, 60, 64, 67], [62, 65, 69, 72], [53, 57, 60, 64], [52, 55, 59, 62]].forEach((c, bar) => {
    const t0 = bar * 4 * beat;
    c.forEach((m) => {
      const o = oc.createOscillator(); o.frequency.value = mt(m);
      const g = oc.createGain(); g.gain.setValueAtTime(0.05, t0); g.gain.exponentialRampToValueAtTime(0.01, t0 + 4 * beat);
      const p = oc.createStereoPanner(); p.pan.value = -0.6;
      o.connect(g).connect(p).connect(oc.destination); o.start(t0); o.stop(t0 + 4 * beat);
    });
    const b = oc.createOscillator(); b.frequency.value = mt(c[0] - 12);
    const bg = oc.createGain(); bg.gain.value = 0.2; b.connect(bg).connect(oc.destination); b.start(t0); b.stop(t0 + 4 * beat);
  });
  [76, 74, 72, 74, 76, 79, 76, 74, 72, 69, 72, 74, 76, 72, 74, 72].forEach((m, i) => {
    const o = oc.createOscillator(); o.type = 'triangle'; o.frequency.value = mt(m);
    const g = oc.createGain(); g.gain.setValueAtTime(0, i * beat); g.gain.linearRampToValueAtTime(0.08, i * beat + 0.02); g.gain.exponentialRampToValueAtTime(0.002, i * beat + beat * 0.9);
    o.connect(g).connect(oc.destination); o.start(i * beat); o.stop(i * beat + beat);
  });
  for (let i = 0; i < 16; i++) {
    const t = i * beat;
    if (i % 2 === 0) {
      const o = oc.createOscillator(); o.frequency.setValueAtTime(140, t); o.frequency.exponentialRampToValueAtTime(45, t + 0.12);
      const g = oc.createGain(); g.gain.setValueAtTime(0.7, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.3);
      o.connect(g).connect(oc.destination); o.start(t); o.stop(t + 0.3);
    } else {
      const nb = oc.createBuffer(1, sr * 0.2, sr); const d = nb.getChannelData(0);
      for (let j = 0; j < d.length; j++) d[j] = (Math.random() * 2 - 1) * Math.exp(-j / (sr * 0.04));
      const s = oc.createBufferSource(); s.buffer = nb; const g = oc.createGain(); g.gain.value = 0.35;
      s.connect(g).connect(oc.destination); s.start(t);
    }
  }
  const buf = await oc.startRendering();
  // 16-bit WAV
  const L = buf.getChannelData(0), R = buf.getChannelData(1), n = L.length;
  const v = new DataView(new ArrayBuffer(44 + n * 4));
  const str = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  str(0, 'RIFF'); v.setUint32(4, 36 + n * 4, true); str(8, 'WAVE'); str(12, 'fmt '); v.setUint32(16, 16, true);
  v.setUint16(20, 1, true); v.setUint16(22, 2, true); v.setUint32(24, sr, true); v.setUint32(28, sr * 4, true);
  v.setUint16(32, 4, true); v.setUint16(34, 16, true); str(36, 'data'); v.setUint32(40, n * 4, true);
  for (let i = 0, o = 44; i < n; i++, o += 4) {
    v.setInt16(o, Math.max(-1, Math.min(1, L[i])) * 32767, true);
    v.setInt16(o + 2, Math.max(-1, Math.min(1, R[i])) * 32767, true);
  }
  document.getElementById('v').src = URL.createObjectURL(new Blob([v.buffer], { type: 'audio/wav' }));
  window.__fixtureReady = true;
})();
