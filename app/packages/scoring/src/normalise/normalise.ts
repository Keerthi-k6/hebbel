/** Mirrors MAX_ANSWER_LENGTH in the contracts (content.ts). Measured in UTF-16 units, like zod's max(). */
export const MAX_NORMALISED_LENGTH = 60;

export type NormaliseResult =
  | { ok: true; norm: string }
  | { ok: false; reason: "empty" | "too_long" };

const CORE = /^[\p{L}\p{N}]$/u;
const MARK = /^\p{M}$/u;

const isCore = (c: string | undefined): boolean =>
  c !== undefined && CORE.test(c);
const isMark = (c: string | undefined): boolean =>
  c !== undefined && MARK.test(c);
const isKept = (c: string | undefined): boolean => c === "+" || c === "#";

/**
 * Index of the first code point to keep. Strips everything that is not a letter or number,
 * except a leading dot that sits right before a letter or number (so `.net` survives).
 */
function startIndex(cps: string[]): number {
  let i = 0;
  while (i < cps.length) {
    const c = cps[i];
    if (isCore(c)) break;
    if (c === "." && cps[i - 1] !== "." && isCore(cps[i + 1])) break;
    i++;
  }
  return i;
}

/**
 * Index just past the last code point to keep. Keeps trailing `+` and `#` runs after a letter
 * or number (`c++`, `c#`) and combining marks that sit on a letter or number.
 */
function endIndex(cps: string[], start: number): number {
  let end = cps.length;
  while (end > start) {
    const c = cps[end - 1];
    if (isCore(c)) break;
    if (isMark(c)) {
      let j = end - 1;
      while (j > start && isMark(cps[j])) j--;
      if (isCore(cps[j])) break;
    } else if (isKept(c)) {
      let j = end - 1;
      while (j > start && isKept(cps[j - 1])) j--;
      if (isCore(cps[j - 1])) break;
    }
    end--;
  }
  return end;
}

/**
 * ADR-006 step 1. NFKC, lower case, `&` to `and`, collapse spaces, strip punctuation at the ends
 * (keeping `+`, `#` and `.` inside words), then reject empty or over-60 results.
 * The length check runs after normalising, because `&` becomes `and` and can add characters.
 * Pure: no I/O. Accents are kept, not folded.
 */
export function normalise(
  raw: string,
  maxLength: number = MAX_NORMALISED_LENGTH,
): NormaliseResult {
  const spaced = raw
    .normalize("NFKC")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/\s+/g, " ");
  const cps = Array.from(spaced);
  const start = startIndex(cps);
  const end = endIndex(cps, start);
  const norm = cps.slice(start, end).join("");
  if (norm.length === 0) return { ok: false, reason: "empty" };
  if (norm.length > maxLength) return { ok: false, reason: "too_long" };
  return { ok: true, norm };
}
