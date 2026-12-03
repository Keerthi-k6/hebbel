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
 * True when the policy maps this verdict to no_signal: the unsure cases (B-24) that a caller
 * such as the API's no-signal retry retries instead of showing the player a result. Takes
 * accepted display strings rather than AcceptedAnswer objects, so a JudgeRequest's `accepted`
 * list fits as-is. Mirrors the no_signal branches of `applyJudgePolicy`; a test in
 * policy.test.ts pins the two together so they cannot drift.
 */
export function isNoSignalVerdict(
  output: JudgeOutput,
  acceptedDisplays: readonly string[],
  policy: PolicyConfig,
): boolean {
  if (output.confidence < policy.confidenceMin) return true;
  if (!output.valid) return output.confidence < policy.hallConfidenceMin;
  if (
    output.matchedDisplay !== null &&
    acceptedDisplays.includes(output.matchedDisplay)
  ) {
    return false;
  }
  // A valid answer needs a real tier estimate. "hall" on a valid verdict contradicts itself.
  return output.tier === null || output.tier === "hall";
}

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
  if (
    isNoSignalVerdict(
      output,
      accepted.map((a) => a.display),
      policy,
    )
  ) {
    return { status: "no_signal", reason: "low_confidence" };
  }
  if (!output.valid) {
    // Sure enough for the judge-v2 positive-evidence hallucination (P2-34).
    return { status: "scored", tier: "hall", matched: null };
  }
  if (output.matchedDisplay !== null) {
    const matched = accepted.find((a) => a.display === output.matchedDisplay);
    if (matched) return { status: "scored", tier: matched.tier, matched };
  }
  // Unreachable through isNoSignalVerdict (a valid, unmatched answer with no usable tier is
  // no_signal); kept as a guard so the type holds without a cast.
  if (output.tier === null || output.tier === "hall") {
    return { status: "no_signal", reason: "low_confidence" };
  }
  return {
    status: "scored",
    tier: capTier(output.tier, policy.unlistedMaxTier),
    matched: null,
  };
}
