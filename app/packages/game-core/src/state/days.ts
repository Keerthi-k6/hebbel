import type { DayId } from "@hebbel/contracts";

export const DEFAULT_GRACE_MINUTES = 10;
const MS_PER_DAY = 86_400_000;

/** UTC day id for a moment in time (ms since epoch). */
export function dayIdAt(nowMs: number): DayId {
  if (!Number.isFinite(nowMs)) throw new RangeError("now must be finite");
  return new Date(nowMs).toISOString().slice(0, 10);
}

function dayStart(dayId: DayId): number {
  return Date.parse(`${dayId}T00:00:00Z`);
}

export function addDays(dayId: DayId, days: number): DayId {
  return dayIdAt(dayStart(dayId) + days * MS_PER_DAY);
}

/** Whole days from a to b (b minus a). */
export function daysBetween(a: DayId, b: DayId): number {
  return Math.round((dayStart(b) - dayStart(a)) / MS_PER_DAY);
}

/** Today, or yesterday while the grace window after midnight is open. */
export function isPlayableDay(
  dayId: DayId,
  nowMs: number,
  graceMinutes: number = DEFAULT_GRACE_MINUTES,
): boolean {
  const today = dayIdAt(nowMs);
  if (dayId === today) return true;
  return (
    dayId === addDays(today, -1) &&
    nowMs < dayStart(today) + graceMinutes * 60_000
  );
}
