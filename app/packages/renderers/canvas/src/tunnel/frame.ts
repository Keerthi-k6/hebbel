import { routePosition, routeSpeed } from "./easing";
import type { TunnelLook, TunnelState } from "./types";
import { bound, clamp } from "./types";

/** Tunnel depth between two route layers, in tunnel units. */
export const LAYER_SPACING = 1.6;
/** Depth of the first layer. */
export const FIRST_LAYER = 1.2;
/** How close the traveller gets to the end, in tunnel units. */
export const END_GAP = 0.35;
/** Base depth constant of the 1/r mapping. */
export const BASE_K = 0.35;
export const MAX_LAYERS = 6;
export const DEFAULT_LAYERS = 5;
/** Seconds the clock wraps at, to keep float precision on a phone. */
const CLOCK_WRAP = 600;

/**
 * Everything one frame needs, resolved from the look, the state and the real
 * time passed. One instance is reused for every frame: no allocation.
 */
export class Frame {
  travel = 0;
  built = 0;
  endV = 1;
  layerCount = DEFAULT_LAYERS;
  readonly layerV = new Float32Array(MAX_LAYERS);
  /** Smoothed speed as a fraction of cruise, 0 to 1. */
  speed = 0;
  stretch = 0.02;
  k = BASE_K;
  brightness = 0.6;
  contrast = 0.9;
  flare = 0;
  streaks = 0;
  roll = 0;
  /** Camera shake in backing pixels (x, y). */
  shakeX = 0;
  shakeY = 0;
  /** 0 to 1, how dead the end of the tunnel looks. */
  dead = 0;
  /** Half size of the traveller, in units of half the shorter screen side. */
  travSize = 0.02;
  /** Real seconds, wrapped. */
  time = 0;
  reduced = false;
  /** Raw time since the first frame, not wrapped, used for the clock. */
  private clock = 0;
  progress = 0;

  /**
   * Resolve one frame. `dtMs` is the real time since the last frame; it is
   * bounded so a slow frame or a hidden tab never makes the motion jump.
   * `minSide` is the shorter backing side in pixels, used for shake.
   */
  update(
    look: TunnelLook,
    state: TunnelState,
    dtMs: number,
    reduced: boolean,
    minSide: number,
  ): void {
    const dt = bound(dtMs, 0, 100, 16) / 1000;
    this.clock += dt;
    this.time = this.clock % CLOCK_WRAP;
    this.reduced = reduced;

    const k = bound(state?.progress, 0, 1, 0);
    const dead = state?.deadEnd === true;
    const n = Math.round(bound(state?.layers, 2, MAX_LAYERS, DEFAULT_LAYERS));
    this.progress = k;
    this.layerCount = n;
    for (let i = 0; i < MAX_LAYERS; i++)
      this.layerV[i] = i < n ? FIRST_LAYER + i * LAYER_SPACING : 99;
    this.endV = FIRST_LAYER + (n - 1) * LAYER_SPACING + 1.2;
    this.travel = routePosition(k, dead) * (this.endV - END_GAP);
    this.built = bound(state?.litDepth, 0, 1, 0) * this.endV;

    const target = routeSpeed(k, dead) * (reduced ? 0.3 : 1);
    this.speed += (target - this.speed) * (1 - Math.exp(-dt * 14));
    this.stretch = 0.02 + look.stretch * this.speed;
    this.k = BASE_K * (1 + (reduced ? 0 : 0.2 * look.flare * this.speed));
    this.contrast = look.contrast;
    this.flare = look.flare;
    this.streaks = look.streaks;

    this.dead = dead ? clamp((k - 0.35) / 0.6, 0, 1) : 0;
    const pulse = 0.5 + 0.5 * Math.sin(this.time * 9);
    this.brightness = look.brightness * (1 - 0.25 * this.dead * pulse);

    if (reduced) {
      this.roll = 0;
      this.shakeX = 0;
      this.shakeY = 0;
    } else {
      this.roll = look.shake * 0.03 * Math.sin(this.time * 0.6);
      const amp = look.shake * this.speed * 0.004 * bound(minSide, 0, 8192, 0);
      this.shakeX = amp * Math.sin(this.time * 31);
      this.shakeY = amp * Math.sin(this.time * 23 + 1.3);
    }

    const dist = Math.max(0.08, this.endV - this.travel);
    this.travSize = clamp(0.207 / dist, 0.012, 0.35);
  }
}
