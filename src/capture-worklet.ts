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
  pool: Float32Array[][];
  constructor() {
    super();
    this.size = 2048;
    this.L = new Float32Array(this.size);
    this.R = new Float32Array(this.size);
    this.n = 0;
    this.pool = [];
    this.port.onmessage = (e) => {
      const pair = e.data;
      if (Array.isArray(pair) && pair[0] instanceof Float32Array && pair[0].length === this.size && this.pool.length < 8) {
        this.pool.push(pair);
      }
    };
  }
  process(inputs: Float32Array[][]) {
    const inp = inputs[0];
    if (!inp || !inp.length) return true;
    const l = inp[0];
    const r = inp[1] || inp[0];
    let offset = 0;
    while (offset < l.length) {
      const take = Math.min(this.size - this.n, l.length - offset);
      this.L.set(l.subarray(offset, offset + take), this.n);
      this.R.set(r.subarray(offset, offset + take), this.n);
      this.n += take;
      offset += take;
      if (this.n === this.size) {
        this.port.postMessage([this.L, this.R], [this.L.buffer, this.R.buffer]);
        const next = this.pool.pop();
        if (next) { this.L = next[0]; this.R = next[1]; }
        else { this.L = new Float32Array(this.size); this.R = new Float32Array(this.size); }
        this.n = 0;
      }
    }
    return true;
  }
}
registerProcessor('flip-capture', FlipCapture);

export {}; // a module of its own (esbuild bundles it as a plain script)
