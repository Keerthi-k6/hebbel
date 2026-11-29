import type { TierId } from "@hebbel/contracts";

/** How a tier looks on screen. Values come from the v7 demo; the weights and timings are visual only. */
export interface TierStyle {
  rgb: string; // "r,g,b"
  weight: number; // how much a neuron brightens when the lesson reaches it
  signalMs: number; // base time per two hops of the signal
}

export const TIER_STYLE: Record<TierId, TierStyle> = {
  hall: { rgb: "255,79,216", weight: 0, signalMs: 900 },
  slop: { rgb: "170,150,118", weight: 0.05, signalMs: 1100 },
  baseline: { rgb: "47,191,106", weight: 0.2, signalMs: 900 },
  fine: { rgb: "61,255,122", weight: 0.45, signalMs: 800 },
  emergent: { rgb: "77,226,255", weight: 0.7, signalMs: 700 },
  frontier: { rgb: "255,233,160", weight: 1, signalMs: 600 },
};

export const NEUTRAL_RGB = "157,230,255";
export const TIER_IDS_LOCAL = Object.keys(TIER_STYLE) as TierId[];

/** The v7 demo's connection and node look. The renderer draws with these; a test pins them. */
export const V7_LOOK = {
  edgeAlphaBase: 0.035,
  edgeAlphaGain: 0.7,
  edgeWidthBase: 0.7,
  edgeWidthGain: 3.4,
  glowInput: 6,
  glowHidden: 4.2,
} as const;
