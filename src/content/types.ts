// Shapes shared across modules. Most state is inferred from the literal in state.ts; these cover
// the objects that are built in one place and passed around (hits, voices, sequencer events, options).

/** a 16 LEVELS or Note Variation override: which pad parameter, and the value/delta */
export interface Level { p: string; x: number; rel?: boolean }

/** a sound that is playing and can be let go of */
export interface Voice {
  done: boolean;
  endAt?: number;
  setDetune?(cents: number, t: number): void;
  release(t: number): void;
  kill(t: number): void;
}

/** how to play a pad */
export interface PlayOpts {
  vel?: number;
  lvl?: Level | null;
  len?: number | null; // seconds; gate / loop pads stop after this
  live?: boolean; // held by a finger: plays until released
  noLayer?: boolean; // prevents recursive pad layering
}

/** a recorded pad hit in a pattern */
export interface SeqEvent {
  t: number; // position in steps
  k: 'chop' | 'drum';
  i: number;
  v: number;
  len?: number; // steps, for gate / loop chops
  lvl?: Level | null;
  take: number;
  recAt: number;
}

/** a pad being held (keyboard, mouse or MIDI) */
export interface Hit {
  k: 'chop' | 'drum';
  i: number;
  pad: number;
  vel: number;
  lvl?: Level | null;
  key?: string;
  repeat?: boolean;
  voice?: Voice | null;
  ev?: SeqEvent | null;
  perf?: string;
  erase?: boolean;
}

/** what the sequencer plays at a step */
export interface StepOpts {
  drums?: boolean;
  chops?: boolean;
  loop?: boolean;
  keys?: boolean;
  mutes?: boolean;
  drumRow?: number;
  repeatOnly?: boolean;
}

/** where sound goes: the live mix or an offline render */
export interface Target {
  ctx: BaseAudioContext;
  drumBus: AudioNode;
  sampleBus: AudioNode;
  keysBus?: AudioNode;
  duck?: any;
  v: { choke: Record<number, Voice[]>; loop?: AudioBufferSourceNode | null; open?: AudioBufferSourceNode | null };
}
