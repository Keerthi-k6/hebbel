import { TIERS, type TierId } from "@hebbel/contracts";
import {
  CHALLENGE_PREFIX,
  challengeTiers,
  decodeChallenge,
  encodeChallenge,
  pointsFor,
} from "@hebbel/game-core";

export const INVALID_CHALLENGE_NOTE = "This challenge link couldn't be opened.";

export type ChallengeState =
  | { status: "none" }
  | { status: "invalid" }
  | { status: "ok"; dayId: string; tiers: TierId[]; points: number };

export const NO_CHALLENGE: ChallengeState = { status: "none" };

/**
 * Reads the page's own fragment. Only game-core decodes it; points are recomputed from the
 * tiers, never taken from the link. Nothing from a rejected fragment is kept.
 */
export function readChallenge(hash: string): ChallengeState {
  if (hash !== "#c" && !hash.startsWith(CHALLENGE_PREFIX)) return NO_CHALLENGE;
  let result: ReturnType<typeof decodeChallenge>;
  try {
    result = decodeChallenge(hash);
  } catch {
    return { status: "invalid" };
  }
  if (!result.ok) return { status: "invalid" };
  const tiers = challengeTiers(result.payload);
  return {
    status: "ok",
    dayId: result.payload.d,
    tiers,
    points: pointsFor(tiers),
  };
}

/** The link to send: this page plus a fragment of tiers and day. No answers. Null if it can't be built. */
export function buildChallengeLink(
  linkBase: string,
  dayId: string,
  tiers: readonly TierId[],
): string | null {
  try {
    // encodeChallenge validates the day id and the seven tiers with the contract schema.
    return linkBase + encodeChallenge(dayId as never, tiers);
  } catch {
    return null;
  }
}

export interface Comparison {
  minePoints: number;
  theirPoints: number;
  outcome: "ahead" | "behind" | "level";
  /** Per prompt, from your side, by tier points. */
  perPrompt: ("win" | "lose" | "tie")[];
  sameDay: boolean;
}

/** Tiers only. Both strips must have seven entries or the comparison is refused. */
export function compareRuns(
  mine: readonly TierId[],
  theirs: Extract<ChallengeState, { status: "ok" }>,
  myDayId: string,
): Comparison | null {
  if (mine.length !== 7 || theirs.tiers.length !== 7) return null;
  const minePoints = pointsFor(mine);
  const theirPoints = theirs.points;
  const perPrompt = mine.map((t, i) => {
    const other = theirs.tiers[i];
    if (!other) return "tie" as const;
    const a = TIERS[t].points;
    const b = TIERS[other].points;
    return a > b
      ? ("win" as const)
      : a < b
        ? ("lose" as const)
        : ("tie" as const);
  });
  return {
    minePoints,
    theirPoints,
    outcome:
      minePoints > theirPoints
        ? "ahead"
        : minePoints < theirPoints
          ? "behind"
          : "level",
    perPrompt,
    sameDay: theirs.dayId === myDayId,
  };
}
