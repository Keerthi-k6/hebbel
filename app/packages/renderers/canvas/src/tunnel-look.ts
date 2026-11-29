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
 * The full look for one answer. Reduced motion drops the shake and the flare. The dev-only chase
 * camera trails the traveller: calmer streaks, no shake, a softer flare.
 */
export function lookFor(
  tier: TierId,
  opts: { reducedMotion: boolean; camera: CameraMode },
): TunnelLook {
  const base = TIER_FX[tier].look;
  const chase = opts.camera === "chase";
  return {
    ...base,
    stretch: base.stretch * (chase ? 0.5 : 1),
    brightness: base.brightness * (chase ? 0.9 : 1),
    flare: opts.reducedMotion ? 0 : base.flare * (chase ? 0.5 : 1),
    shake: opts.reducedMotion || chase ? 0 : base.shake,
    streaks: opts.reducedMotion ? Math.min(base.streaks, 24) : base.streaks,
    color: rgbOf(tier),
  };
}

/** How the mascot reacts when the signal arrives: happy, smug or meh, dizzy for a dead end. */
export function arrivalMood(tier: TierId, reachesOutput: boolean): MascotMood {
  if (!reachesOutput || tier === "hall") return "dizzy";
  if (tier === "slop" || tier === "baseline") return "meh";
  if (tier === "frontier") return "smug";
  return "happy";
}
