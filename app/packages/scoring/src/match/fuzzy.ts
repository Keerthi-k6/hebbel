import { editDistance } from "./distance";
import { answerForms, type MatchableAnswer } from "./exact";

/** Same shape as PolicyConfig.fuzzyMaxDistance in the contracts. */
export interface FuzzyLimits {
  short: number;
  medium: number;
  long: number;
}

/** ADR-006: none up to 3 characters, 1 for 4 to 7, 2 for 8 or more. */
export const DEFAULT_FUZZY_LIMITS: FuzzyLimits = {
  short: 0,
  medium: 1,
  long: 2,
};

/** Allowed edits for a normalised answer, by its length in characters. */
export function maxDistanceFor(
  norm: string,
  limits: FuzzyLimits = DEFAULT_FUZZY_LIMITS,
): number {
  const n = Array.from(norm).length;
  if (n <= 3) return limits.short;
  if (n <= 7) return limits.medium;
  return limits.long;
}

export interface FuzzyMatch<A extends MatchableAnswer> {
  kind: "fuzzy";
  answer: A;
  distance: number;
}

/**
 * ADR-006 step 3. `norm` must already be normalised. The closest answer wins. If two different
 * answers share the best distance, there is no match. Several forms of one answer are not a tie.
 */
export function matchFuzzy<A extends MatchableAnswer>(
  norm: string,
  answers: readonly A[],
  limits: FuzzyLimits = DEFAULT_FUZZY_LIMITS,
): FuzzyMatch<A> | null {
  const max = maxDistanceFor(norm, limits);
  if (max <= 0) return null;
  let best: { answer: A; distance: number } | null = null;
  let tied = false;
  for (const answer of answers) {
    let d = max + 1;
    for (const f of answerForms(answer)) {
      d = Math.min(d, editDistance(norm, f.norm, max));
    }
    if (d > max) continue;
    if (!best || d < best.distance) {
      best = { answer, distance: d };
      tied = false;
    } else if (d === best.distance) {
      tied = true;
    }
  }
  if (!best || tied) return null;
  return { kind: "fuzzy", ...best };
}
