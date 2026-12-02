import { TIERS, type TierId } from "@hebbel/contracts";

/**
 * The brief's mascot lines, one per tier (ops/design-brief-v9.md, result-cards table).
 * Sentence case; the retro look is done in CSS.
 */
export const TIER_LINES: Record<TierId, string> = {
  hall: "An impressive amount of confidence. A dead end.",
  slop: "Valid. A very short meeting was held.",
  baseline: "Solid. A modest weight, a steady signal.",
  fine: "Nice pick. The network takes notice.",
  emergent: "Several neurons have requested a follow-up.",
  frontier: "The entire network is making a fuss.",
};

export const SIGNAL_LOST_LINE = "Time’s up. Nothing reached the pixel.";
export const NO_SIGNAL_MESSAGE = "no signal. try again";

export function isTierId(value: unknown): value is TierId {
  return typeof value === "string" && Object.hasOwn(TIERS, value);
}

/** Returns the URL string only for http and https links, else null. */
export function safeHttpUrl(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  try {
    const u = new URL(raw);
    return u.protocol === "http:" || u.protocol === "https:" ? u.href : null;
  } catch {
    return null;
  }
}
