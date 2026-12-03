import type { AcceptedAnswer } from "@hebbel/contracts";

/**
 * The rarity rule (D-121, option A): a tier is never hand-drafted, it derives
 * from the answer's normalised share of its prompt. These four cut points are
 * estimates the owner can tune, and this object is the only place they exist.
 */
export const TIER_SHARE_THRESHOLDS = {
  /** At or above this share an answer is the one everyone gives: slop. (Estimate: 0.30.) */
  slopMin: 0.3,
  /** Baseline starts here. (Estimate: 0.15.) */
  baselineMin: 0.15,
  /** Fine starts here. (Estimate: 0.05.) */
  fineMin: 0.05,
  /** Emergent starts here; below it the answer is frontier. (Estimate: 0.01.) */
  emergentMin: 0.01,
} as const;

/**
 * Maps a normalised share (the answer's slice of its prompt's total, 0 to 1)
 * to its tier: slop at 0.30 and above, baseline 0.15 to 0.30, fine 0.05 to
 * 0.15, emergent 0.01 to 0.05, frontier under 0.01 (all estimates). Each
 * band's lower bound is inclusive, so the bands tile 0 to 1 without gaps.
 * Throws on a share outside 0 to 1: that is unnormalised input, and scoring
 * on it would be silent nonsense.
 */
export function tierFromShare(share: number): AcceptedAnswer["tier"] {
  if (!Number.isFinite(share) || share < 0 || share > 1) {
    throw new RangeError(
      `share must be a finite number between 0 and 1, got ${share}`,
    );
  }
  const t = TIER_SHARE_THRESHOLDS;
  if (share >= t.slopMin) return "slop";
  if (share >= t.baselineMin) return "baseline";
  if (share >= t.fineMin) return "fine";
  if (share >= t.emergentMin) return "emergent";
  return "frontier";
}

/**
 * Normalises raw per-prompt shares (D-121): each divided by the prompt's sum,
 * so the results sum to 1 within floating point and each lies in 0 to 1.
 * Throws when the sum is not a finite number above zero: there is nothing to
 * divide by, and the pipeline gate rejects such data anyway.
 */
export function normaliseShares(shares: readonly number[]): number[] {
  const sum = shares.reduce((a, b) => a + b, 0);
  if (!Number.isFinite(sum) || sum <= 0) {
    throw new RangeError(
      `shares must sum to a finite number above zero to normalise, got ${sum}`,
    );
  }
  return shares.map((s) => s / sum);
}
