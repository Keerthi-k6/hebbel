import type { MascotMood, TierId } from "@hebbel/contracts";

/** The three sound styles. Numbers are ported from the v8 prototype. */
export type StyleName = "kalimba" | "glass" | "retro";

export interface Palette {
  label: string;
  voice: "bell" | "pluck" | "chip";
  /** Low-pass cutoff in Hz. */
  lp: number;
  /** Reverb length in seconds and its decay exponent. */
  verb: number;
  verbDecay: number;
  /** Reverb send level. */
  wet: number;
  /** Base note level. */
  note: number;
  /** Base note decay in seconds. */
  decay: number;
}

export const DEFAULT_STYLE: StyleName = "kalimba";

export const PALETTES: Record<StyleName, Palette> = {
  glass: {
    label: "Glass",
    voice: "bell",
    lp: 7000,
    verb: 1.5,
    verbDecay: 3,
    wet: 0.2,
    note: 0.25,
    decay: 0.3,
  },
  kalimba: {
    label: "Kalimba",
    voice: "pluck",
    lp: 4800,
    verb: 1.1,
    verbDecay: 3.2,
    wet: 0.15,
    note: 0.26,
    decay: 0.26,
  },
  retro: {
    label: "Retro",
    voice: "chip",
    lp: 5600,
    verb: 0.5,
    verbDecay: 4.5,
    wet: 0.07,
    note: 0.22,
    decay: 0.16,
  },
};

export function isStyleName(value: unknown): value is StyleName {
  return typeof value === "string" && Object.hasOwn(PALETTES, value);
}

/** Middle of the phone-speaker band: C5. */
export const C5 = 523.25;
/** Major pentatonic from C5, in semitones, climbing along the path. */
export const LADDER: readonly number[] = [
  0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24,
];
/** A dead end steps down instead. */
export const HALL_LADDER: readonly number[] = [7, 4, 2, 0, -3, -5];

export type ChordTier = Exclude<TierId, "hall">;
export const CHORD: Record<ChordTier, readonly number[]> = {
  slop: [7],
  baseline: [0, 7],
  fine: [0, 4, 7],
  emergent: [0, 4, 7, 12],
  frontier: [0, 7, 12, 16, 19],
};
export const CHORD_DECAY: Record<ChordTier, number> = {
  slop: 1.5,
  baseline: 2.5,
  fine: 3,
  emergent: 3.2,
  frontier: 4,
};

/** One tone: [f0, f1, duration s, level, delay s, vibrato Hz, vibrato depth Hz]. Kept 390 Hz to 1.8 kHz. */
export type VoiceTone = readonly [
  number,
  number,
  number,
  number,
  number,
  number?,
  number?,
];

export type VoiceName =
  | "listen"
  | "think"
  | "joy"
  | "excited"
  | "smug"
  | "meh"
  | "dizzy"
  | "sad"
  | "dim";

export const VOICES: Record<VoiceName, readonly VoiceTone[]> = {
  listen: [[600, 900, 0.12, 0.5, 0]],
  think: [[523, 587, 0.1, 0.32, 0]],
  joy: [
    [784, 880, 0.08, 0.5, 0, 16, 10],
    [988, 1109, 0.11, 0.5, 0.09, 16, 12],
  ],
  excited: [
    [880, 920, 0.07, 0.45, 0],
    [1109, 1150, 0.07, 0.45, 0.065],
    [1319, 1370, 0.08, 0.45, 0.13],
    [1760, 1740, 0.12, 0.2, 0.2],
  ],
  smug: [
    [494, 466, 0.13, 0.5, 0],
    [392, 415, 0.2, 0.5, 0.15],
  ],
  meh: [[392, 384, 0.17, 0.45, 0]],
  dizzy: [[880, 440, 1.0, 0.42, 0, 8, 30]],
  sad: [[660, 440, 0.45, 0.42, 0, 6, 8]],
  dim: [[523, 330, 0.5, 0.32, 0, 5, 6]],
};

/** Moods that have a voice. `awake` and `sleep` stay silent. */
const VOICED_MOODS: readonly MascotMood[] = [
  "listen",
  "think",
  "happy",
  "smug",
  "meh",
  "dizzy",
  "sad",
  "dim",
];

export function isVoicedMood(value: unknown): value is MascotMood {
  return (
    typeof value === "string" &&
    (VOICED_MOODS as readonly string[]).includes(value)
  );
}

/** Maps a contract mood to a v8 voice. `happy` is `excited` with a strong tier, else `joy`. */
export function voiceFor(mood: MascotMood, strong: boolean): VoiceName | null {
  switch (mood) {
    case "happy":
      return strong ? "excited" : "joy";
    case "listen":
    case "think":
    case "smug":
    case "meh":
    case "dizzy":
    case "sad":
    case "dim":
      return mood;
    default:
      return null;
  }
}
