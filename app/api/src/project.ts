import {
  type AcceptedAnswer,
  type NoSignalReason,
  type Prompt,
  type RarityReveal,
  type ScoredAnswer,
  ScoredAnswerSchema,
  type ScoredBy,
  TIERS,
  type TierId,
} from "@hebbel/contracts";

/** What the lock row keeps. No aliases, no sources, no judge reason. */
export interface StoredResult {
  tier: TierId;
  matchedId: string | null;
  scoredBy: ScoredBy;
  countKey: string;
}

export type PublicReason =
  | "unrecognised"
  | "low_confidence"
  | "judge_unavailable"
  | "budget_exhausted";

/** The public enum has no `empty` or `too_long`; both read as an unrecognised answer. */
export function publicReason(reason: NoSignalReason | string): PublicReason {
  switch (reason) {
    case "low_confidence":
    case "judge_unavailable":
    case "budget_exhausted":
      return reason;
    default:
      return "unrecognised";
  }
}

/**
 * Projects a scored outcome to the public response (ADR-012). Only the tier values, the matched
 * display and the prompt's explanation leave the Worker. Aliases, other accepted answers,
 * sources and the judge `reason` do not. The strict schema is the last check.
 */
export function projectScored(
  prompt: Prompt,
  stored: StoredResult,
  rarity: RarityReveal,
  contentVersion: string,
): ScoredAnswer {
  const t = TIERS[stored.tier];
  const matched: AcceptedAnswer | undefined = stored.matchedId
    ? prompt.answers.find((a) => a.id === stored.matchedId)
    : undefined;
  return ScoredAnswerSchema.parse({
    kind: "scored",
    tier: stored.tier,
    points: t.points,
    weight: t.weight,
    lossFactor: t.lossFactor,
    display: matched?.display ?? null,
    ...(prompt.explanation ? { explanation: prompt.explanation } : {}),
    rarity,
    scoredBy: stored.scoredBy,
    contentVersion,
  });
}
