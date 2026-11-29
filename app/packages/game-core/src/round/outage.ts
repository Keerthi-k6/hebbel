/**
 * When a timer running out should void the prompt instead of timing it out
 * (D-048 Q4). Pure: the input is the plain list of replies this prompt has
 * produced, in order; there is no clock and no network here.
 */

/** The replies the current prompt can produce, narrowed to what matters here. */
export type OutageReply =
  | {
      kind: "no_signal";
      reason:
        | "unrecognised"
        | "low_confidence"
        | "judge_unavailable"
        | "budget_exhausted";
    }
  | { kind: "scored" }
  | { kind: "locked" };

const OUTAGE_REASONS: readonly string[] = [
  "judge_unavailable",
  "budget_exhausted",
];

/**
 * True only when the last reply for this prompt was an outage reply
 * (`judge_unavailable` or `budget_exhausted`) and no reply after it was a
 * counted `no_signal`, a score or a lock. False when nothing was sent at all
 * (a plain timeout), after any counted `no_signal` reply, and after a scored
 * reply: those prompts were the player's to miss.
 */
export function outageVoid(replies: readonly OutageReply[]): boolean {
  const last = replies.at(-1);
  return last?.kind === "no_signal" && OUTAGE_REASONS.includes(last.reason);
}
