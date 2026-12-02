import type { MascotMood, TierId } from "@hebbel/contracts";
import type { CueOptions, VoiceOptions } from "../audio";

/**
 * What the director needs from sound (P1-58). The real implementation is the audio module
 * (../audio), which satisfies this interface as it is; the director depends only on the
 * interface, so its tests use a fake and the game plays on in silence when audio is missing.
 * The director never imports the Web Audio engine itself.
 */
export interface DirectorAudio {
  cue(name: string, options?: CueOptions): void;
  voice(mood: MascotMood, options?: VoiceOptions): void;
  unlock(): Promise<boolean>;
  setEnabled(on: boolean): void;
  setStyle(name: string): void;
  /** True while the tunnel whoosh runs: unimportant voices stay quiet. */
  setWhooshActive(on: boolean): void;
  /** Cuts the whoosh and any queued cue (skip). */
  cut(): void;
}

/** Pause between the arrival cue and the mood voice, as v8 does (estimate). */
export const VOICE_DELAY_S = 0.3;

/** Whoosh length for a tier with no known flight time (estimate). */
export const DEFAULT_WHOOSH_MS = 1800;

/** A think blip every 420 ms while the route lights (T:1873; estimate for the drift). */
export const THINK_BLOOP_MS = 420;

/**
 * Flight times per tier, copied as estimates from the renderer's TIER_FX table. The director
 * cannot import the renderer (ADR-003), so these are estimates: a drift only changes how long
 * the whoosh lasts, never the game.
 */
const FLIGHT_MS: Partial<Record<TierId, number>> = {
  hall: 4300,
  slop: 5600,
  baseline: 4700,
  fine: 4000,
  emergent: 3300,
  frontier: 2700,
};

/** One layer gap of the chase route, in the renderer's world units (estimate; layout.ts). */
const ROUTE_GAP_UNITS = 135;
/** The route length the reference divides by for its clamp (T:2483). */
const ROUTE_REF_UNITS = 700;
/** The reference's clamp bounds (T:2483: `clamp((sEnd - sStart) / 700, .55, 1.4)`). */
export const ROUTE_CLAMP_MIN = 0.55;
export const ROUTE_CLAMP_MAX = 1.4;
/** The reference's speed factor in fast mode (T:1957): .35, not the half the old table used. */
export const FAST_FACTOR = 0.35;

/**
 * The route's length in layer gaps: to the mascot on a success (every layer gap plus the
 * mascot's own link), to the dead neuron otherwise. An estimate the whoosh clamp runs on.
 */
export function routeGaps(
  reachesOutput: boolean,
  layerCount: number,
  deadLayer: number | null,
): number {
  if (reachesOutput) return Math.max(1, layerCount);
  return Math.max(1, deadLayer ?? 1);
}

/**
 * How long the whoosh lasts: the tier's flight time scaled by the reference's route-length
 * clamp (T:2483) and its speed factor (T:1957) — fast mode runs at .35, not half. Reduced
 * effects keep the calm half. The route length is an estimate (see routeGaps): a drift only
 * changes how long the whoosh lasts, never the game.
 */
export function whooshMs(
  tier: TierId,
  fast: boolean,
  reduced: boolean,
  gaps: number,
): number {
  const base = FLIGHT_MS[tier] ?? DEFAULT_WHOOSH_MS;
  const len = Math.max(0, gaps) * ROUTE_GAP_UNITS;
  const clamp = Math.max(
    ROUTE_CLAMP_MIN,
    Math.min(ROUTE_CLAMP_MAX, len / ROUTE_REF_UNITS),
  );
  return Math.round(
    base * clamp * (fast ? FAST_FACTOR : 1) * (reduced ? 0.5 : 1),
  );
}

/** A strong tier (emergent, frontier) turns the happy voice into the excited one, as v8 does. */
export function isStrongTier(tier: TierId): boolean {
  return tier === "emergent" || tier === "frontier";
}

/**
 * Stereo pan for one neuron note: 0 for the first note, then alternating right and left at
 * .3, the reference's rule (T:2503, T:2508) — not the left-to-right sweep the old run used.
 */
export function neuronPan(step: number): number {
  if (!Number.isFinite(step) || step <= 0) return 0;
  return step % 2 === 1 ? 0.3 : -0.3;
}
