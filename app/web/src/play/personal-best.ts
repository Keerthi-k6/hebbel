import { type DayRecord, PlayerStateV1Schema } from "@hebbel/contracts";

/** The run maximum: seven Frontier answers (the brief's rule), as in the HUD. */
const RUN_MAX_POINTS = 700;

/**
 * The personal best, derived from the stored player state (D-065 item 5). No storage
 * change: the maximum `points` over `history`, read on the device only.
 */
export interface PersonalBestInfo {
  /** The best run so far, the last one included; null when nothing is recorded. */
  best: number | null;
  /** The best before the last finished run; null when the last run was the first. */
  previousBest: number | null;
  /** The last finished run, or null. */
  last: DayRecord | null;
}

export const NO_RECORD: PersonalBestInfo = {
  best: null,
  previousBest: null,
  last: null,
};

function maxPoints(records: readonly DayRecord[]): number | null {
  let max: number | null = null;
  for (const r of records) {
    if (max === null || r.points > max) max = r.points;
  }
  return max;
}

/**
 * Derives the personal best from the stored state. A corrupt or missing state reads
 * as no record and never throws.
 */
export function personalBest(state: unknown): PersonalBestInfo {
  const parsed = PlayerStateV1Schema.safeParse(state);
  if (!parsed.success) return NO_RECORD;
  const history = parsed.data.history;
  const last = history[history.length - 1] ?? null;
  return {
    best: maxPoints(history),
    previousBest: maxPoints(history.slice(0, -1)),
    last,
  };
}

/**
 * The recap's record line, or null when there is nothing to say. A full charge and
 * a zero have their own lines; a first record and an improvement follow (the brief's
 * run-recap table). "Train again" is not built: the lines carry no action.
 */
export function recordLine(
  score: number,
  info: PersonalBestInfo,
): string | null {
  if (Number.isFinite(score) && score >= RUN_MAX_POINTS) {
    return "Full charge. All seven answers reached Frontier.";
  }
  if (!Number.isFinite(score) || score <= 0) {
    return "The pixel is still waiting. Give it another shot.";
  }
  // No stored record (missing or corrupt state): no claim at all.
  if (info.last === null) return null;
  if (info.previousBest === null) return "Personal best set.";
  if (score > info.previousBest) {
    return `New personal best. +${score - info.previousBest} pts`;
  }
  return null;
}
