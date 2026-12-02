import { TIERS, type TierId } from "@hebbel/contracts";
import { isTierId } from "./tiers";

export const EMPTY_GLYPH = "·";
/** The mark for a round that ran out of time (B-26): its own glyph, never the empty dot. */
export const TIMEOUT_GLYPH = "~";
/** What a timed-out round is called, in labels and assistive text. */
export const SIGNAL_LOST = "Signal lost";
export const BATCH_COUNT = 7;

/**
 * The run maximum: seven Frontier answers (the brief's rule). The same number the
 * HUD's chargePercent uses; kept local so this module stays free of component imports.
 */
export const RUN_MAX = 700;

export interface ShareInput {
  /** The run score, the display-only points total (D-067b). */
  score: number;
  /** One entry per prompt; null for a prompt not yet answered. Unknown values show as empty. */
  tiers: readonly (TierId | null | undefined)[];
}

function whole(n: number): number {
  return Number.isFinite(n) ? Math.max(0, Math.round(n)) : 0;
}

/** The pixel charge: the run score as a percentage of 700, clamped to 0..100 (D-067b). */
export function shareCharge(score: number): number {
  if (!Number.isFinite(score)) return 0;
  return Math.min(100, Math.max(0, Math.round((score / RUN_MAX) * 100)));
}

export function tierGlyphs(tiers: ShareInput["tiers"]): string[] {
  return Array.from({ length: BATCH_COUNT }, (_, i) => {
    const t = tiers[i];
    return isTierId(t) ? TIERS[t].glyph : EMPTY_GLYPH;
  });
}

/**
 * A tile's label for assistive tech: round number, tier and points (the brief's rule).
 * A timeout reads as signal lost, a missing answer as not answered.
 */
export function tileLabel(
  position: number,
  item: TierId | "timeout" | null | undefined,
): string {
  const round = `Round ${position}`;
  if (item === "timeout") return `${round} · ${SIGNAL_LOST} · 0 pts`;
  const tier = isTierId(item) ? TIERS[item] : null;
  return tier
    ? `${round} · ${tier.name} · ${tier.points} pts`
    : `${round} · not answered`;
}

/**
 * The pasteable result, the brief's block exactly (ops/design-brief-v9.md, run recap):
 * the score line, the seven result glyphs, the pixel charge. Nothing else: no mascot
 * line, no epoch or loss line, no answers, no prompt text.
 */
export function buildShareText(input: ShareInput): string {
  const score = whole(input.score);
  const glyphs = tierGlyphs(input.tiers).join(" ");
  return [
    `HEBBEL · ${score} / ${RUN_MAX}`,
    glyphs,
    `Pixel charge · ${shareCharge(score)}%`,
  ].join("\n");
}
