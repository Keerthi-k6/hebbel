/**
 * P2-37 (B-24 live follow-up 2): a deterministic keyboard-mash guard. The live judge answers
 * a confident invalid for gibberish whatever the prompt says, so mash must never reach it.
 * The signal set is deliberately conservative — a "no vowels" rule is NOT in it, because npm,
 * LLVM, btrfs, gdb and ssh are real vowel-less answers:
 *
 * (a) the whole input is a run of 5 or more letters that all sit on one keyboard row
 *     (qwertyuiop / asdfghjkl / zxcvbnm), case-insensitive;
 * (b) the whole input is one character repeated 3 or more times.
 *
 * Nothing else triggers the guard. Spaces, digits, punctuation and any off-row letter leave
 * it cold, so no sentence, no acronym and no near-mash typo is caught. The known residual
 * (documented, accepted): a valid but UNLISTED answer whose text is itself a single-row run
 * of 5+ letters — the only real English collision is "qwerty" — routes to no_signal instead
 * of the judge. no_signal is the design's kind outcome for anything unclear, and the cure is
 * the bank listing the answer (the B-22 data-gap class), not the judge.
 *
 * Expects normalised text (ADR-006 step 1) but is case-insensitive on its own. Pure: no I/O,
 * no judge calls, no budget.
 */
const KEYBOARD_ROWS = ["qwertyuiop", "asdfghjkl", "zxcvbnm"] as const;

const rowOf = (c: string): string | null => {
  for (const row of KEYBOARD_ROWS) {
    if (row.includes(c)) return row;
  }
  return null;
};

export function isKeyboardMash(norm: string): boolean {
  const cps = Array.from(norm.toLowerCase());
  const first = cps[0] ?? "";
  // (b) one character, three or more times over: zzzz, qqqqq.
  if (cps.length >= 3 && cps.every((c) => c === first)) return true;
  // (a) a single-row letter run of five or more: asdfgh, qwerty.
  if (cps.length < 5) return false;
  const row = rowOf(first);
  return row !== null && cps.every((c) => rowOf(c) === row);
}
