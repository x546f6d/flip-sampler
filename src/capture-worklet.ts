// FLIP — capture worklet. Runs on the audio thread and hands the video's audio to the panel in
// 2048-sample blocks. Unlike the old ScriptProcessor, a busy YouTube page can't make it drop audio:
// blocks just queue up until the page has time for them.

// the AudioWorklet global scope (not in TypeScript's DOM types)
declare class AudioWorkletProcessor { readonly port: MessagePort; }
declare function registerProcessor(name: string, ctor: new () => AudioWorkletProcessor): void;

class FlipCapture extends AudioWorkletProcessor {
  size: number;
  L: Float32Array;
  R: Float32Array;
  n: number;
  constructor() {
    super();
    this.size = 2048;
    this.L = new Float32Array(this.size);
    this.R = new Float32Array(this.size);
    this.n = 0;
  }
  process(inputs: Float32Array[][]) {
    const inp = inputs[0];
    if (!inp || !inp.length) return true;
    const l = inp[0];
    const r = inp[1] || inp[0];
    for (let i = 0; i < l.length; i++) {
      this.L[this.n] = l[i];
      this.R[this.n] = r[i];
      if (++this.n === this.size) {
        this.port.postMessage([this.L, this.R], [this.L.buffer, this.R.buffer]);
        this.L = new Float32Array(this.size);
        this.R = new Float32Array(this.size);
        this.n = 0;
      }
    }
    return true;
  }
}
registerProcessor('flip-capture', FlipCapture);

export {}; // a module of its own (esbuild bundles it as a plain script)
