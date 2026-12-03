import type { AcceptedAnswer } from "@hebbel/contracts";
import { normaliseShares, tierFromShare } from "@hebbel/scoring";
import { ContentError } from "./paths.ts";

/**
 * Decimals kept in a stored share (an estimate): 0.0001 is one hundredth of a
 * percent, far finer than the drafted estimates deserve. After rounding, the
 * drift against 1 is put back on the largest share, so a stored prompt still
 * sums to 1 and the verify gate re-derives the same tiers.
 */
export const SHARE_DECIMALS = 4;

const factor = 10 ** SHARE_DECIMALS;

/**
 * The stored form of a normalised distribution: each share rounded to
 * SHARE_DECIMALS, the rounding drift added to the largest share so the stored
 * values still sum to 1 (within floating point). Empty input is impossible at
 * the call sites (a prompt has at least the contract minimum of answers) and
 * normaliseShares already refuses it.
 */
export function storedShares(normalised: readonly number[]): number[] {
  const rounded = normalised.map((s) => Math.round(s * factor) / factor);
  const drift = 1 - rounded.reduce((a, b) => a + b, 0);
  let at = 0;
  let max = Number.NEGATIVE_INFINITY;
  rounded.forEach((s, i) => {
    if (s > max) {
      max = s;
      at = i;
    }
  });
  return rounded.map((s, i) =>
    i === at ? Math.round((s + drift) * factor) / factor : s,
  );
}

/**
 * An answer's slice of its prompt's share sum, at the stored resolution. The
 * division alone is not enough: a stored prompt sums to 1 in decimal but the
 * binary float can land on 1.0000000000000002, which tips a share sitting
 * exactly on a band boundary (0.15, 0.05) into the wrong band. Rounding to
 * SHARE_DECIMALS snaps back to the stored value, so the gate re-derives the
 * tier the derivation stored.
 */
export function shareSlice(estShare: number, sum: number): number {
  return Math.round((estShare / sum) * factor) / factor;
}

/** The shape of a drafted answer before the schema parse (model JSON, untrusted). */
export interface DraftedAnswer {
  display?: unknown;
  tier?: unknown;
  estShare?: unknown;
}

/**
 * The rarity derivation (D-121, option A) applied to one prompt's drafted
 * answers: the drafted shares are normalised per prompt, stored rounded, and
 * the tier computes from the stored share. The drafted tier is never read —
 * the generator drafts only the share.
 *
 * Throws a ContentError when an answer has no usable share or the shares sum
 * to nothing, so the generate repair loop feeds the reason back to the model
 * and the run never stages a day the verify gate would reject.
 */
export function deriveRarity(
  answers: readonly DraftedAnswer[],
): { tier: AcceptedAnswer["tier"]; estShare: number }[] {
  // An empty list is the schema's problem (the contract minimum), not the
  // rarity rule's: let it reach the schema parse and fail there.
  if (answers.length === 0) return [];
  const shares = answers.map((a) => {
    const s = a?.estShare;
    if (typeof s !== "number" || !Number.isFinite(s) || s < 0 || s > 1) {
      throw new ContentError(
        `answer "${String(a?.display ?? "?")}" has no usable estShare (a finite number between 0 and 1 is required: the tier derives from it)`,
      );
    }
    return s;
  });
  let normalised: number[];
  try {
    normalised = normaliseShares(shares);
  } catch (e) {
    throw new ContentError(
      `this prompt's shares cannot be normalised (${e instanceof Error ? e.message : "unknown error"}); the tier derives from the normalised share, so the shares must sum to a finite number above zero`,
    );
  }
  return storedShares(normalised).map((s) => ({
    tier: tierFromShare(s),
    estShare: s,
  }));
}
