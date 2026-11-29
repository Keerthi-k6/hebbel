import type { MascotMood, TierId } from "@hebbel/contracts";
import { TIER_STYLE } from "./tiers";
import type { TunnelLook } from "./tunnel";

/**
 * The look table: what the tunnel feels like for each tier. Values come from the v8 prototype's
 * `FX` table (flight time, brightness, flare, shake, streaks, stretch, contrast). Tier sets the
 * width, brightness, speed and flares of the flight (D-032b).
 */
export interface TierFx {
  /** Flight time at speed 1, in ms. A slower flight reads as a weaker answer. */
  flightMs: number;
  look: Omit<TunnelLook, "color">;
}

export const TIER_FX: Record<TierId, TierFx> = {
  hall: {
    flightMs: 4300,
    look: {
      stretch: 0.45,
      contrast: 0.9,
      brightness: 0.85,
      flare: 0.25,
      shake: 0.35,
      streaks: 40,
    },
  },
  slop: {
    flightMs: 5600,
    look: {
      stretch: 0.14,
      contrast: 0.84,
      brightness: 0.42,
      flare: 0,
      shake: 0,
      streaks: 20,
    },
  },
  baseline: {
    flightMs: 4700,
    look: {
      stretch: 0.28,
      contrast: 0.88,
      brightness: 0.62,
      flare: 0,
      shake: 0.12,
      streaks: 32,
    },
  },
  fine: {
    flightMs: 4000,
    look: {
      stretch: 0.48,
      contrast: 0.92,
      brightness: 0.82,
      flare: 0.3,
      shake: 0.3,
      streaks: 46,
    },
  },
  emergent: {
    flightMs: 3300,
    look: {
      stretch: 0.78,
      contrast: 0.96,
      brightness: 1,
      flare: 0.65,
      shake: 0.55,
      streaks: 62,
    },
  },
  frontier: {
    flightMs: 2700,
    look: {
      stretch: 1.15,
      contrast: 1,
      brightness: 1.25,
      flare: 1,
      shake: 0.9,
      streaks: 80,
    },
  },
};

export type CameraMode = "first-person" | "chase";

function rgbOf(tier: TierId): [number, number, number] {
  const [r = "255", g = "255", b = "255"] = TIER_STYLE[tier].rgb.split(",");
  return [Number(r) / 255, Number(g) / 255, Number(b) / 255];
}

/**
 * The full look for one answer. Reduced motion drops the shake and the flare. The camera no
 * longer changes the warp look: the warp tunnel only draws in First person, and the chase
 * scene reads the shared brightness, flare, shake and streaks at their full tier values.
 */
export function lookFor(
  tier: TierId,
  opts: { reducedMotion: boolean },
): TunnelLook {
  const base = TIER_FX[tier].look;
  return {
    ...base,
    flare: opts.reducedMotion ? 0 : base.flare,
    shake: opts.reducedMotion ? 0 : base.shake,
    streaks: opts.reducedMotion ? Math.min(base.streaks, 24) : base.streaks,
    color: rgbOf(tier),
  };
}

/**
 * The chase scene's own tier look, value for value from the terminal page's `FX` table: the
 * tube width, the ring gap, the rail count, the spark count, the camera roll and the pulse the
 * tier adds to the field of view. The flight time, brightness, flare, shake and streaks are
 * the shared `TIER_FX` values, which come from the same table.
 */
export interface ChaseFx {
  /** Ring radius in world units (the page's `tube`). */
  tube: number;
  /** Rings this far apart along the route (the page's `gap`; smaller is denser). */
  gap: number;
  /** Spiral rails around the tube (the page's `rails`). */
  rails: number;
  /** Sparks in the arrival burst (the page's `sparks`). */
  sparks: number;
  /** Camera roll amplitude, radians (the page's `roll`). */
  roll: number;
  /** How much the tier adds to the field of view at speed (the page's `fov`). */
  fovPulse: number;
}

export const CHASE_FX: Record<TierId, ChaseFx> = {
  hall: { tube: 9, gap: 22, rails: 4, sparks: 10, roll: 0.05, fovPulse: 4 },
  slop: { tube: 6, gap: 30, rails: 3, sparks: 4, roll: 0.025, fovPulse: 0 },
  baseline: { tube: 9, gap: 25, rails: 4, sparks: 8, roll: 0.04, fovPulse: 4 },
  fine: { tube: 12, gap: 21, rails: 6, sparks: 12, roll: 0.06, fovPulse: 8 },
  emergent: {
    tube: 15,
    gap: 18,
    rails: 6,
    sparks: 18,
    roll: 0.08,
    fovPulse: 13,
  },
  frontier: {
    tube: 19,
    gap: 16,
    rails: 8,
    sparks: 28,
    roll: 0.1,
    fovPulse: 20,
  },
};

/** How the mascot reacts when the signal arrives: happy, smug or meh, dizzy for a dead end. */
export function arrivalMood(tier: TierId, reachesOutput: boolean): MascotMood {
  if (!reachesOutput || tier === "hall") return "dizzy";
  if (tier === "slop" || tier === "baseline") return "meh";
  if (tier === "frontier") return "smug";
  return "happy";
}
