// Globals FLIP sets on the page (run-once guard, local test hooks) and the AudioWorklet scope.
export {};
declare global {
  interface Window {
    __crateSampler?: boolean;
    __crate?: any;
    __flip?: any;
  }
}
