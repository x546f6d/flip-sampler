// FLIP Sampler — live performance FX on the master (SP-style): DJ filter, tape stop, stutter.
// Everything is native Web Audio nodes with scheduled automation, so it is sample-accurate and
// adds no latency when idle. Used for live playback only (exports stay clean).

function build(ctx) {
  const G = (v = 1) => { const g = ctx.createGain(); g.gain.value = v; return g; };
  const input = G(), output = G();

  // DJ filter: one knob, left = low-pass, right = high-pass
  const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 22000; lp.Q.value = 0.7;
  const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 10; hp.Q.value = 0.7;

  // tape stop: a delay whose time grows quadratically = playback speed falling to zero
  const tape = ctx.createDelay(3);
  tape.delayTime.value = 0;
  const tapeGain = G(1);

  // stutter: freeze a slice of the music in a delay loop with feedback = 1
  const dry = G(1), capIn = G(1), loop = ctx.createDelay(4), fb = G(0), wet = G(0);
  input.connect(lp); lp.connect(hp); hp.connect(tape); tape.connect(tapeGain);
  tapeGain.connect(dry); dry.connect(output);
  tapeGain.connect(capIn); capIn.connect(loop); loop.connect(fb); fb.connect(loop); loop.connect(wet); wet.connect(output);

  const ramp = (p, from, to, t, dt = 0.004) => { p.setValueAtTime(from, t); p.linearRampToValueAtTime(to, t + dt); };
  const hold = (p, t) => { try { p.cancelAndHoldAtTime(t); } catch (e) { p.cancelScheduledValues(t); } };

  function setFilter(v, t = ctx.currentTime) { // v: -100..100
    const lpHz = v < 0 ? 22000 * Math.pow(150 / 22000, -v / 100) : 22000;
    const hpHz = v > 0 ? 10 * Math.pow(6000 / 10, v / 100) : 10;
    const q = Math.abs(v) > 3 ? 0.7 + (Math.abs(v) / 100) * 5 : 0.7;
    lp.frequency.setTargetAtTime(lpHz, t, 0.02);
    hp.frequency.setTargetAtTime(hpHz, t, 0.02);
    lp.Q.setTargetAtTime(v < 0 ? q : 0.7, t, 0.02);
    hp.Q.setTargetAtTime(v > 0 ? q : 0.7, t, 0.02);
  }

  let tapeOn = false;
  function tapeStop(t = ctx.currentTime, T = 1.1) {
    if (tapeOn) return;
    tapeOn = true;
    const n = 96;
    const curve = new Float32Array(n);
    for (let i = 0; i < n; i++) { const tau = (i / (n - 1)) * T; curve[i] = (tau * tau) / (2 * T); }
    hold(tape.delayTime, t);
    tape.delayTime.setValueAtTime(0, t);
    tape.delayTime.setValueCurveAtTime(curve, t + 0.001, T);
    hold(tapeGain.gain, t);
    tapeGain.gain.linearRampToValueAtTime(1, t + 0.004);
    tapeGain.gain.setValueAtTime(1, t + T * 0.5);
    tapeGain.gain.linearRampToValueAtTime(0, t + T * 0.98);
  }
  function tapeRelease(t = ctx.currentTime) {
    if (!tapeOn) return;
    tapeOn = false;
    hold(tapeGain.gain, t);
    tapeGain.gain.linearRampToValueAtTime(0, t + 0.003);
    hold(tape.delayTime, t);
    tape.delayTime.setValueAtTime(0, t + 0.004);
    tapeGain.gain.setTargetAtTime(1, t + 0.006, 0.01);
  }

  let stut: { t0: number; t1: number; capT: number } | null = null;
  // repeat the slice that starts at t0 and lasts len seconds, until released
  function stutter(t0, len) {
    const prev = stut;
    len = Math.min(3.9, Math.max(0.02, len));
    const t1 = t0 + len;
    [capIn.gain, fb.gain, wet.gain, dry.gain, loop.delayTime].forEach((p) => hold(p, t0));
    if (prev) {
      dry.gain.linearRampToValueAtTime(1, t0 + 0.003);
      wet.gain.linearRampToValueAtTime(0, t0 + 0.003);
      fb.gain.linearRampToValueAtTime(0, t0 + 0.003);
      capIn.gain.linearRampToValueAtTime(1, t0 + 0.003);
    } else {
      capIn.gain.setValueAtTime(1, t0);
      fb.gain.setValueAtTime(0, t0);
      wet.gain.setValueAtTime(0, t0);
      dry.gain.setValueAtTime(1, t0);
    }
    loop.delayTime.setValueAtTime(len, t0 + (prev ? 0.004 : 0));
    const capT = Math.max(t0 + (prev ? 0.005 : 0.001), t1 - 0.003);
    ramp(capIn.gain, 1, 0, capT, 0.003);
    ramp(fb.gain, 0, 1, capT, 0.003);
    ramp(wet.gain, 0, 1, capT, 0.004);
    ramp(dry.gain, 1, 0, capT, 0.004);
    stut = { t0, t1, capT };
  }
  function stutterRelease(t = ctx.currentTime) {
    if (!stut) return;
    const beforeFreeze = t < stut.capT;
    stut = null;
    [capIn.gain, fb.gain, wet.gain, dry.gain, loop.delayTime].forEach((p) => hold(p, t));
    if (beforeFreeze) {
      dry.gain.linearRampToValueAtTime(1, t + 0.003);
      wet.gain.linearRampToValueAtTime(0, t + 0.003);
      fb.gain.linearRampToValueAtTime(0, t + 0.003);
      capIn.gain.linearRampToValueAtTime(1, t + 0.003);
    } else {
      ramp(dry.gain, 0, 1, t, 0.005);
      ramp(wet.gain, 1, 0, t, 0.005);
      ramp(fb.gain, 1, 0, t + 0.005, 0.003);
      ramp(capIn.gain, 0, 1, t + 0.005, 0.003);
    }
  }

  return { input, output, setFilter, tapeStop, tapeRelease, stutter, stutterRelease, get tapeOn() { return tapeOn; }, get stuttering() { return !!stut; } };
}

const CratePerf = { build, STUTTERS: [['1/4', 1], ['1/8', 0.5], ['1/16', 0.25], ['1/32', 0.125]] as [string, number][] };
export default CratePerf;
