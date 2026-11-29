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

/**
 * The rest of the demo's shine (D-061 item 3), at v7 brightness: bold and warm, not blown out.
 * Values are the v7 demo's unless noted; the renderer draws with these and the tests pin them.
 */
export const SHINE = {
  /**
   * Node glow and core (v7). The glow radius per kind lives in V7_LOOK, the core radius in the
   * layout's nodeRadius; this block carries the alphas and the glow size.
   */
  nodes: {
    glowSizeBase: 2.6, // glow sprite: r * (2.6 + 3.4 * lvl)
    glowSizeGain: 3.4,
    glowAlphaBase: 0.16, // .16 + .75 * lvl * pul + .15 * (1 - lvl) * pul
    glowAlphaGain: 0.75,
    glowAlphaRest: 0.15,
    pulseBase: 0.75, // pul = .75 + .25 * sin
    pulseGain: 0.25,
    coreAlphaBase: 0.35, // core fill .35 + .65 * lvl
    coreAlphaGain: 0.65,
    rimAlphaBase: 0.25, // pale rim .25 + .4 * lvl
    rimAlphaGain: 0.4,
  },
  /**
   * The active route (v7): the width follows the tier's weight, the core burns at the demo's .95,
   * and a soft halo (the v8 demo's anti-blowout device) carries the glow so the colour stays.
   */
  route: {
    widthBase: 1.6, // (1.6 + 2.6 * weight) * U * s
    widthGain: 2.6,
    widthCap: 12,
    haloAlpha: 0.08,
    haloWidthGain: 2.6, // lw * 2.6, at most 30
    haloWidthCap: 30,
    coreAlpha: 0.95, // v7: .95 * bright, the brightest thing on the board with the signal
    failAlpha: 0.95, // the dead end dashes at the same brightness
    headSize: 9, // the signal head: a glow of 9 * U * s at .9 where the route tip is
    headAlpha: 0.9,
    dashUnit: 5, // the dead end dashes 5 * U on, 5 * U off
  },
  /** Bloom (v7 and v8): the additive glow layers around the board. */
  bloom: {
    signalGlowSize: 22, // the overview signal: a 22 * U glow at full strength...
    signalGlowAlpha: 1,
    signalCoreSize: 7, // ...with a white hot 7 * U core
    pulseSize: 7, // idle pulses: a 7 * U glow, alpha sin(p * pi) * .75
    pulseAlpha: 0.75,
    trailSize: 5, // the signal's trail: 5 * U squares fading over 420 ms
    trailAlpha: 0.7,
    trailMs: 420,
    mascotGlowSize: 9, // the mascot's aura: cell * 9
    mascotGlowIdle: 0.2, // aura at rest, .32 from stage 3
    mascotGlowStrong: 0.32,
    mascotGlowFeed: 0.8, // plus .8 while being fed
    edgeFlashAlpha: 0.9, // the backward wave's white flash
    edgeFlashWidthBase: 1.2,
    edgeFlashWidthGain: 3,
    ringAlpha: 0.8, // celebration rings
    stageFlashAlpha: 0.16, // the cyan flash when the mascot evolves
  },
} as const;

/**
 * The brightest each element may draw: the v7 ceiling per element, so the shine never blows out.
 * The renderer clamps against these and the tests check every formula stays under its cap.
 */
export const SHINE_CAPS = {
  nodeGlow: 0.91, // the v7 glow formula peaks at .16 + .75
  routeCore: 0.95,
  routeHalo: 0.08,
  signalHead: 1,
  mascotGlow: 1,
  pulse: 0.75,
  trail: 0.7,
  edgeFlash: 0.9,
  ring: 0.8,
  stageFlash: 0.16,
} as const;
