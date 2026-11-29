import type { MascotMood, TierId } from "@hebbel/contracts";
import { TIER_IDS } from "@hebbel/contracts";
import { type Engine, type EnginePlay, makeEngine } from "./engine";
import {
  CHORD,
  type ChordTier,
  DEFAULT_STYLE,
  isStyleName,
  isVoicedMood,
  type StyleName,
  voiceFor,
} from "./palettes";

export const STYLE_KEY = "hebbel.sound.style";
const LOG_LIMIT = 300;
const NEURON_MAX_INDEX = 64;
const VOICE_GAP_MS = 400;
const DUCK_WINDOW_MS = 1500;
const GESTURES = [
  "pointerdown",
  "pointerup",
  "touchend",
  "click",
  "keydown",
] as const;

export type CueName =
  | "neuron"
  | "chord"
  | "deadend"
  | "lost"
  | "whoosh"
  | "boing"
  | "voice";

export interface CueOptions {
  /** neuron: position along the path, 0 or more. */
  index?: number;
  /** neuron and chord: the tier the route ended in. */
  tier?: TierId;
  /** neuron: stereo position, -1 to 1. */
  pan?: number;
  /** whoosh: length in milliseconds. */
  duration?: number;
  /** Seconds to wait before the cue starts. */
  delay?: number;
  /** voice (through `cue`): the mood to voice. */
  mood?: MascotMood;
  /** voice: a strong tier turns `happy` into the excited voice. */
  strong?: boolean;
  force?: boolean;
  paired?: boolean;
}

export interface VoiceOptions {
  strong?: boolean;
  /** Skips the rate limit and the whoosh skip. */
  force?: boolean;
  /** Paired with a boing: skips the rate limit. */
  paired?: boolean;
  delay?: number;
}

export interface AudioLogEvent {
  t: number;
  kind: "sfx" | "voice";
  name: string;
  palette: StyleName;
  played: boolean;
  skipped?: string;
  error?: string;
  /** neuron: scheduled start in ms after the context was created. */
  at?: number;
}

/** The slice of Storage the module uses. */
export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export interface AudioDeps {
  /** The AudioContext constructor. Defaults to the browser's (with the webkit fallback). */
  AudioContext?: (new () => AudioContext) | null;
  storage?: StorageLike | null;
  /** Milliseconds, monotonic. */
  now?: () => number;
}

export interface Audio {
  unlock(): Promise<boolean>;
  setEnabled(on: boolean): void;
  setStyle(name: string): void;
  getStyle(): StyleName;
  cue(name: string, options?: CueOptions): void;
  voice(mood: MascotMood, options?: VoiceOptions): void;
  /** True when sound is on and the context is running. */
  ready(): boolean;
  log(): readonly AudioLogEvent[];
  /** The tunnel whoosh is at its peak: voices are skipped. */
  setWhooshActive(on: boolean): void;
  /** Stops the whoosh and any queued cue (the skip cut). Also clears the whoosh gate. */
  cut(): void;
  /** Listens for gestures (and visibility changes) until the context runs. Returns a detach function. */
  attachGestureUnlock(target: EventTarget): () => void;
  dispose(): void;
}

function defaultCtor(): (new () => AudioContext) | null {
  try {
    const g = globalThis as unknown as {
      AudioContext?: new () => AudioContext;
      webkitAudioContext?: new () => AudioContext;
    };
    return g.AudioContext ?? g.webkitAudioContext ?? null;
  } catch {
    return null;
  }
}

function defaultStorage(): StorageLike | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

function defaultNow(): number {
  return typeof performance !== "undefined" ? performance.now() : Date.now();
}

const finite = (v: unknown): v is number =>
  typeof v === "number" && Number.isFinite(v);
const isTier = (v: unknown): v is TierId =>
  typeof v === "string" && (TIER_IDS as readonly string[]).includes(v);
const isChordTier = (v: unknown): v is ChordTier =>
  isTier(v) && Object.hasOwn(CHORD, v);
const delayOf = (v: unknown) => (finite(v) ? Math.min(10, Math.max(0, v)) : 0);

export function createAudio(deps: AudioDeps = {}): Audio {
  const Ctor =
    deps.AudioContext === undefined ? defaultCtor() : deps.AudioContext;
  const storage = deps.storage === undefined ? defaultStorage() : deps.storage;
  const now = deps.now ?? defaultNow;

  let ctx: AudioContext | null = null;
  let engine: Engine | null = null;
  let t0 = 0;
  let enabled = true;
  let disposed = false;
  let whooshActive = false;
  let lastVoice = Number.NEGATIVE_INFINITY;
  let lastChord = Number.NEGATIVE_INFINITY;
  /**
   * The last voice asked for while the context was still locked, so the first tap can play it:
   * the tap unlocks the audio and the same gesture's voice is replayed once it runs (P1-58).
   */
  let pendingVoice: { mood: MascotMood; opts: VoiceOptions } | null = null;
  let style: StyleName = DEFAULT_STYLE;
  const events: AudioLogEvent[] = [];
  const stateListeners = new Set<() => void>();
  const cleanups: (() => void)[] = [];

  try {
    const stored = storage?.getItem(STYLE_KEY);
    if (isStyleName(stored)) style = stored;
  } catch {
    // A storage that throws is the same as no storage.
  }

  function record(
    kind: "sfx" | "voice",
    name: string,
    extra: Partial<AudioLogEvent> = {},
  ): AudioLogEvent {
    const e: AudioLogEvent = {
      t: Math.round(now()),
      kind,
      name,
      palette: style,
      played: false,
      ...extra,
    };
    events.push(e);
    if (events.length > LOG_LIMIT) events.shift();
    return e;
  }

  const running = () => ctx !== null && ctx.state === "running";
  const ready = () => !disposed && enabled && running();

  function notifyState() {
    for (const fn of [...stateListeners]) {
      try {
        fn();
      } catch {
        // A listener must not break the others.
      }
    }
  }

  function tryResume(): Promise<void> {
    try {
      if (ctx && ctx.state !== "running" && typeof ctx.resume === "function") {
        return Promise.resolve(ctx.resume()).then(
          () => undefined,
          () => undefined,
        );
      }
    } catch {
      // resume() threw: stay locked, try again on the next gesture.
    }
    return Promise.resolve();
  }

  function onStateChange() {
    if (disposed || !ctx) return;
    if (ctx.state === "interrupted" || ctx.state === "suspended")
      void tryResume();
    notifyState();
  }

  async function unlock(): Promise<boolean> {
    if (disposed || !enabled) return false;
    try {
      if (!ctx) {
        if (!Ctor) return false;
        const c = new Ctor();
        ctx = c;
        t0 = c.currentTime;
        engine = makeEngine(c, style);
        try {
          // A silent one-sample buffer unlocks audio on iOS Safari inside the gesture.
          const b = c.createBuffer(1, 1, 22050);
          const s = c.createBufferSource();
          s.buffer = b;
          s.connect(c.destination);
          s.start(0);
        } catch {
          // Keep going: resume() may still work.
        }
        try {
          c.addEventListener?.("statechange", onStateChange);
        } catch {
          // No statechange events: the gestures still work.
        }
      }
      await tryResume();
    } catch {
      ctx = null;
      engine = null;
    }
    notifyState();
    const p = pendingVoice;
    if (ready() && p) {
      pendingVoice = null;
      voice(p.mood, { ...p.opts, force: true });
    }
    return ready();
  }

  function setEnabled(on: boolean) {
    if (disposed) return;
    enabled = !!on;
  }

  function setStyle(name: string) {
    if (disposed) return;
    style = isStyleName(name) ? name : DEFAULT_STYLE;
    try {
      storage?.setItem(STYLE_KEY, style);
    } catch {
      // The choice still holds for this session.
    }
    if (ctx && engine) {
      try {
        engine.out.disconnect();
      } catch {
        // Already disconnected.
      }
      try {
        engine = makeEngine(ctx, style);
      } catch {
        engine = null;
      }
    }
  }

  function run(e: AudioLogEvent, play: EnginePlay, delay: number) {
    if (!ctx || !engine) return;
    try {
      const at = engine.play(play, ctx.currentTime + 0.01 + delay);
      if (play.name === "neuron") e.at = Math.round((at - t0) * 1000);
    } catch (err) {
      e.played = false;
      e.error = String(err);
    }
  }

  function cue(name: string, o: CueOptions = {}) {
    if (disposed) return;
    const opts = o && typeof o === "object" ? o : {};
    let play: EnginePlay | null = null;
    switch (name) {
      case "neuron": {
        const i = opts.index;
        if (
          finite(i) &&
          Number.isInteger(i) &&
          i >= 0 &&
          i <= NEURON_MAX_INDEX &&
          isTier(opts.tier)
        ) {
          play = {
            name,
            index: i,
            tier: opts.tier,
            pan: finite(opts.pan) ? opts.pan : 0,
          };
        }
        break;
      }
      case "chord":
        if (isChordTier(opts.tier)) play = { name, tier: opts.tier };
        break;
      case "deadend":
      case "lost":
        play = { name };
        break;
      case "whoosh":
        play = {
          name,
          duration: finite(opts.duration)
            ? Math.min(10000, Math.max(0, opts.duration))
            : 2000,
        };
        break;
      case "boing":
        play = { name, gain: 1 };
        break;
      case "voice":
        voice(opts.mood as MascotMood, opts);
        return;
      default:
        break;
    }
    if (!play) {
      record("sfx", String(name).slice(0, 24), { skipped: "invalid" });
      return;
    }
    if (name === "chord") lastChord = now();
    const e = record("sfx", name);
    if (!enabled) {
      e.skipped = "off";
      return;
    }
    if (!running()) {
      e.skipped = "locked";
      return;
    }
    e.played = true;
    run(e, play, delayOf(opts.delay));
  }

  function voice(mood: MascotMood, o: VoiceOptions = {}) {
    if (disposed) return;
    const opts = o && typeof o === "object" ? o : {};
    if (!isVoicedMood(mood)) {
      record("voice", String(mood).slice(0, 24), { skipped: "invalid" });
      return;
    }
    const e = record("voice", mood);
    const t = now();
    if (!opts.force) {
      if (t - lastVoice < VOICE_GAP_MS && !opts.paired) {
        e.skipped = "rate";
        return;
      }
      if (whooshActive) {
        e.skipped = "whoosh";
        return;
      }
    }
    lastVoice = t;
    if (!enabled) {
      e.skipped = "off";
      return;
    }
    if (!running()) {
      e.skipped = "locked";
      pendingVoice = { mood, opts };
      return;
    }
    const v = voiceFor(mood, !!opts.strong);
    if (!v) return;
    e.played = true;
    run(
      e,
      {
        name: "voice",
        voice: v,
        gain: t - lastChord < DUCK_WINDOW_MS ? 0.35 : 1,
      },
      delayOf(opts.delay),
    );
  }

  function attachGestureUnlock(target: EventTarget): () => void {
    let armed = false;
    let detached = false;
    const onGesture = () => {
      void unlock().then(() => {
        if (running()) disarm();
      });
    };
    const onVisible = () => {
      if (disposed || !ctx) return;
      void tryResume().then(() => {
        if (!running()) arm();
      });
    };
    const onState = () => {
      if (running()) disarm();
      else arm();
    };
    function arm() {
      if (armed || detached || disposed) return;
      armed = true;
      for (const g of GESTURES)
        target.addEventListener(g, onGesture, { passive: true });
    }
    function disarm() {
      if (!armed) return;
      armed = false;
      for (const g of GESTURES) target.removeEventListener(g, onGesture);
    }
    target.addEventListener("visibilitychange", onVisible);
    stateListeners.add(onState);
    arm();
    const detach = () => {
      detached = true;
      disarm();
      target.removeEventListener("visibilitychange", onVisible);
      stateListeners.delete(onState);
    };
    cleanups.push(detach);
    return detach;
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    for (const fn of cleanups.splice(0)) {
      try {
        fn();
      } catch {
        // Nothing to undo.
      }
    }
    stateListeners.clear();
    const c = ctx;
    ctx = null;
    engine = null;
    if (c) {
      try {
        c.removeEventListener?.("statechange", onStateChange);
      } catch {
        // Ignore.
      }
      try {
        void Promise.resolve(c.close()).catch(() => undefined);
      } catch {
        // A failed close is fine.
      }
    }
  }

  return {
    unlock,
    setEnabled,
    setStyle,
    getStyle: () => style,
    cue,
    voice,
    ready,
    log: () => events.slice(),
    setWhooshActive: (on) => {
      if (!disposed) whooshActive = !!on;
    },
    cut: () => {
      // Cleared even when there is nothing to stop, so a skip never leaves the gate shut.
      whooshActive = false;
      if (disposed || !ctx || !engine) return;
      try {
        engine.cut(ctx.currentTime + 0.005);
      } catch {
        // A failed cut leaves the sound playing; that is not an error.
      }
    },
    attachGestureUnlock,
    dispose,
  };
}
