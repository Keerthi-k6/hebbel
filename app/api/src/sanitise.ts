/**
 * P2-07: report note hygiene (D-029, ADR-012). A note is free text from the player, so
 * before it is stored every character that can hide, reverse or reorder text is removed:
 * the C0 and C1 control characters, the line separators U+2028/U+2029, the bidi marks and
 * overrides (U+200E, U+200F, U+202A-U+202E, U+2066-U+2069) and the zero-width characters
 * (U+200B-U+200D, U+FEFF). What is left is collapsed to single spaces and trimmed. The
 * length limit is enforced by the schema before this runs, so cleaning only shortens.
 *
 * The class is built from code points, not `\u` escapes: escapes of invisible characters
 * do not survive the formatter, and no regex literal should hold them literally.
 */

/** Inclusive code-point ranges removed from a note, one per rule. */
const HOSTILE_RANGES: readonly (readonly [number, number])[] = [
  [0x0000, 0x001f], // C0 controls
  [0x007f, 0x009f], // C1 controls
  [0x2028, 0x2029], // line separators
  [0x200e, 0x200f], // left-to-right and right-to-left marks
  [0x202a, 0x202e], // bidi embedding and overrides
  [0x2066, 0x2069], // bidi isolates
  [0x200b, 0x200d], // zero-width space, joiner, non-joiner
  [0xfeff, 0xfeff], // byte order mark
];

const hex4 = (n: number): string => n.toString(16).padStart(4, "0");

/** One character class per rule; nothing outside these classes is touched. */
const HOSTILE = new RegExp(
  `[${HOSTILE_RANGES.map(([lo, hi]) => `\\u${hex4(lo)}-\\u${hex4(hi)}`).join("")}]`,
  "g",
);

/**
 * Cleans a report note. Returns the cleaned text, or null when nothing readable is left
 * (an empty note, whitespace only, or hostile characters only).
 */
export function cleanNote(note: string): string | null {
  const cleaned = note.replace(HOSTILE, "").replace(/\s+/g, " ").trim();
  return cleaned.length === 0 ? null : cleaned;
}
