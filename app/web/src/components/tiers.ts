import { TIERS, type TierId } from "@hebbel/contracts";

/** Dry one-liners per tier. Sentence case; the retro look is done in CSS. */
export const TIER_LINES: Record<TierId, string> = {
  hall: "The model made that one up.",
  slop: "Pure slop. The weight barely moved.",
  baseline: "Solid. A modest weight, a steady signal.",
  fine: "Nice pick. The network takes notice.",
  emergent: "Emergent ability unlocked.",
  frontier: "Frontier. The whole network lights up.",
};

export const SIGNAL_LOST_LINE = "The timer ran out before any signal arrived.";
export const NO_SIGNAL_MESSAGE = "no signal. try again";

export function isTierId(value: unknown): value is TierId {
  return typeof value === "string" && Object.hasOwn(TIERS, value);
}

/** Loss change text from the tier's factor: "loss +12%" or "loss −18%". */
export function lossText(tier: TierId): string {
  const f = TIERS[tier].lossFactor;
  const pct = Math.round(Math.abs(1 - f) * 100);
  return f > 1 ? `loss +${pct}%` : `loss −${pct}%`;
}

/** Weight text: "weight lost" for a hallucination, else "weight 0.45". */
export function weightText(tier: TierId): string {
  return tier === "hall"
    ? "weight lost"
    : `weight ${TIERS[tier].weight.toFixed(2)}`;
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
