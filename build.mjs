// Builds the extension into dist/: bundles the TypeScript with esbuild and copies the static files.
//   node build.mjs          one build
//   node build.mjs --watch  rebuild on every change
import * as esbuild from 'esbuild';
import fs from 'node:fs';

const watch = process.argv.includes('--watch');
fs.rmSync('dist', { recursive: true, force: true });
fs.cpSync('static', 'dist', { recursive: true });
// the AI stem splitter's runtime (onnxruntime-web, WebGPU + WebAssembly build), loaded by ai.html
fs.mkdirSync('dist/ort', { recursive: true });
for (const f of ['ort-wasm-simd-threaded.jsep.mjs', 'ort-wasm-simd-threaded.jsep.wasm']) fs.copyFileSync(`node_modules/onnxruntime-web/dist/${f}`, `dist/ort/${f}`);

const common = { outdir: 'dist', bundle: true, target: 'chrome110', charset: 'utf8', legalComments: 'none', logLevel: 'info' };
const builds = [
  // content scripts and worklets are plain scripts, not modules
  { ...common, format: 'iife', entryPoints: { content: 'src/content/main.ts', background: 'src/background.ts', 'midi-bridge': 'src/midi-bridge.ts', 'capture-worklet': 'src/capture-worklet.ts' } },
  // the AI page is a module (onnxruntime loads its WebAssembly with import())
  { ...common, format: 'esm', entryPoints: { ai: 'src/ai/main.ts' } },
];

if (watch) {
  for (const b of builds) await (await esbuild.context(b)).watch();
  fs.watch('static', { recursive: true }, () => {
    try { fs.cpSync('static', 'dist', { recursive: true }); } catch (e) { /* transient during save */ }
  });
} else {
  for (const b of builds) await esbuild.build(b);
}
