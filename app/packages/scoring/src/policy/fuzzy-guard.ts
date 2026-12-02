import type { PolicyConfig } from "@hebbel/contracts";
import {
  answerForms,
  editDistance,
  type FuzzyMatch,
  type MatchableAnswer,
  maxDistanceFor,
} from "../match";

/** The digits of a form, in order. `gpt-4` and `gpt4` share "4"; `gpt-5` has "5". */
export function digitsOf(norm: string): string {
  return (norm.match(/\p{Nd}/gu) ?? []).join("");
}

/**
 * ADR-006 step 3 plus the D-007 digit guard. Same rules as `matchFuzzy` (closest answer wins, a
 * tie between different answers is no match, several forms of one answer are not a tie), but
 * with `blockOnDigitDifference` a form whose digits differ from the input is not a candidate.
 *
 * The edit limit comes from the INPUT length, not the answer length: a 3-character input never
 * fuzzes, even against a longer answer; a 7-character input gets 1 edit even against an
 * 8-character answer. This is the same reading as `matchFuzzy` and ADR-006.
 */
export function matchFuzzyGuarded<A extends MatchableAnswer>(
  norm: string,
  answers: readonly A[],
  limits: PolicyConfig["fuzzyMaxDistance"],
  blockOnDigitDifference: boolean,
): FuzzyMatch<A> | null {
  const max = maxDistanceFor(norm, limits);
  if (max <= 0) return null;
  const inputDigits = digitsOf(norm);
  let best: { answer: A; distance: number } | null = null;
  let tied = false;
  for (const answer of answers) {
    let d = max + 1;
    for (const f of answerForms(answer)) {
      if (blockOnDigitDifference && digitsOf(f.norm) !== inputDigits) continue;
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
