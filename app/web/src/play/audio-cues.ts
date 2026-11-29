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

/** The whoosh lasts as long as the flight: fast mode and reduced effects run twice as fast. */
export function whooshMs(
  tier: TierId,
  fast: boolean,
  reduced: boolean,
): number {
  const base = FLIGHT_MS[tier] ?? DEFAULT_WHOOSH_MS;
  return Math.round(base / ((fast ? 2 : 1) * (reduced ? 2 : 1)));
}

/** A strong tier (emergent, frontier) turns the happy voice into the excited one, as v8 does. */
export function isStrongTier(tier: TierId): boolean {
  return tier === "emergent" || tier === "frontier";
}

/**
 * Stereo pan for one neuron note: the run sweeps from the left speaker to the right as the
 * route lights, from the ratio step / steps (estimate; v8 alternated the channels instead).
 */
export function neuronPan(step: number, steps: number): number {
  if (!Number.isFinite(steps) || steps <= 0) return 0;
  return Math.max(-1, Math.min(1, (step / steps) * 2 - 1));
}
