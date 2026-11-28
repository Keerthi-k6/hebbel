import type { PolicyConfig } from "@hebbel/contracts";

/** ADR-006 working values. Config (`JUDGE_UNLISTED_MAX_TIER` and friends) overrides these. */
export const DEFAULT_POLICY_CONFIG: PolicyConfig = {
  confidenceMin: 0.6,
  hallConfidenceMin: 0.8,
  unlistedMaxTier: "emergent",
  fuzzyMaxDistance: { short: 0, medium: 1, long: 2 },
  maxAnswerLength: 60,
};

/**
 * Match-policy options that are not part of the frozen `PolicyConfig` contract.
 * `blockFuzzyOnDigitDifference` is owner decision D-007: a fuzzy match is refused when the two
 * forms differ in their digits, so `gpt-5` never fuzzes to `gpt-4`. Exact and alias matches are
 * never affected. Default on.
 */
export interface ScoreOptions {
  blockFuzzyOnDigitDifference: boolean;
}

export const DEFAULT_SCORE_OPTIONS: ScoreOptions = {
  blockFuzzyOnDigitDifference: true,
};
