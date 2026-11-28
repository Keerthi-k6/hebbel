import {
  type AcceptedAnswer,
  type JudgeOutput,
  type NoSignalReason,
  type PolicyConfig,
  TIERS,
  type TierId,
} from "@hebbel/contracts";

export type PolicyDecision =
  | { status: "no_signal"; reason: Extract<NoSignalReason, "low_confidence"> }
  | { status: "scored"; tier: TierId; matched: AcceptedAnswer | null };

const capTier = (tier: TierId, cap: TierId): TierId =>
  TIERS[tier].index > TIERS[cap].index ? cap : tier;

/**
 * ADR-006 policy layer, applied to a validated judge output.
 * - confidence below `confidenceMin`: no_signal.
 * - invalid: hallucination only at `hallConfidenceMin` or more; otherwise no_signal.
 * - valid and matching an accepted answer: that answer's curated tier.
 * - valid but unlisted: the judge's tier, capped at `unlistedMaxTier`.
 *
 * `matchedDisplay` is model output. It counts only when it equals an accepted display exactly.
 * Anything else is ignored and the answer is treated as unlisted (so it is capped, never lifted).
 */
export function applyJudgePolicy(
  output: JudgeOutput,
  accepted: readonly AcceptedAnswer[],
  policy: PolicyConfig,
): PolicyDecision {
  if (output.confidence < policy.confidenceMin) {
    return { status: "no_signal", reason: "low_confidence" };
  }
  if (!output.valid) {
    if (output.confidence >= policy.hallConfidenceMin) {
      return { status: "scored", tier: "hall", matched: null };
    }
    return { status: "no_signal", reason: "low_confidence" };
  }
  if (output.matchedDisplay !== null) {
    const matched = accepted.find((a) => a.display === output.matchedDisplay);
    if (matched) return { status: "scored", tier: matched.tier, matched };
  }
  // A valid answer needs a real tier estimate. "hall" on a valid verdict contradicts itself.
  if (output.tier === null || output.tier === "hall") {
    return { status: "no_signal", reason: "low_confidence" };
  }
  return {
    status: "scored",
    tier: capTier(output.tier, policy.unlistedMaxTier),
    matched: null,
  };
}
