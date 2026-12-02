import { type Day, DaySchema } from "@hebbel/contracts";
import { BUNDLED_DAYS_B64, BUNDLED_FIXTURES_B64 } from "./bundled.generated";

export interface ContentSet {
  /** Published days by id. */
  days: Map<string, Day>;
  /** Used only when no published day exists for today. */
  fixture: Day | null;
}

const decode = (b64: string): unknown =>
  JSON.parse(
    new TextDecoder().decode(
      Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)),
    ),
  );

/** Validates every bundled day with the contract schema. Throws on the first bad file. */
export function loadContent(
  daysB64: readonly string[] = BUNDLED_DAYS_B64,
  fixturesB64: readonly string[] = BUNDLED_FIXTURES_B64,
): ContentSet {
  const days = new Map<string, Day>();
  for (const b64 of daysB64) {
    const day = DaySchema.parse(decode(b64));
    if (day.status === "published") days.set(day.dayId, day);
  }
  const fixtures = fixturesB64.map((b64) => DaySchema.parse(decode(b64)));
  return { days, fixture: fixtures[0] ?? null };
}

export interface DayClock {
  now: Date;
  resetUtcOffsetMinutes: number;
  graceMinutes: number;
}

const DAY_MS = 86_400_000;

/** The day id for an instant, with the reset offset applied. */
export function dayIdAt(now: Date, offsetMinutes: number): string {
  return new Date(now.getTime() + offsetMinutes * 60_000)
    .toISOString()
    .slice(0, 10);
}

/** Seconds until the next reset. */
export function secondsToReset(clock: DayClock): number {
  const shifted = clock.now.getTime() + clock.resetUtcOffsetMinutes * 60_000;
  return Math.max(
    1,
    Math.ceil((DAY_MS - (((shifted % DAY_MS) + DAY_MS) % DAY_MS)) / 1000),
  );
}

export interface OpenDays {
  today: Day | null;
  /** Today, plus yesterday while the grace window lasts. */
  open: Day[];
}

/**
 * Today's day is the published day for today's date. When there is none, the fixture day
 * stands in only behind the local-play signal (D-047: the dev stub is on), so production
 * never serves the fixture day as today when a day fails to publish (D-029): it gets the
 * empty-day path instead. Defaults to false, so a caller that forgets the flag is safe.
 *
 * `pinFixture` (P2-30) is stronger and dev-only: the fixture day is today whatever is
 * published, so the local e2e suite plays a day it controls instead of whatever the owner
 * has published. Callers gate it on the local-play signal and a non-production env; the
 * flag itself never reaches a deploy (the leak test in app.test.ts).
 */
export function openDays(
  content: ContentSet,
  clock: DayClock,
  allowFixture = false,
  pinFixture = false,
): OpenDays {
  const todayId = dayIdAt(clock.now, clock.resetUtcOffsetMinutes);
  const today = pinFixture
    ? (content.fixture ?? content.days.get(todayId) ?? null)
    : (content.days.get(todayId) ?? (allowFixture ? content.fixture : null));
  const open: Day[] = today ? [today] : [];
  const shifted = clock.now.getTime() + clock.resetUtcOffsetMinutes * 60_000;
  const msIntoDay = ((shifted % DAY_MS) + DAY_MS) % DAY_MS;
  if (msIntoDay < clock.graceMinutes * 60_000) {
    const yesterday = content.days.get(
      dayIdAt(
        new Date(clock.now.getTime() - DAY_MS),
        clock.resetUtcOffsetMinutes,
      ),
    );
    if (yesterday && yesterday !== today) open.push(yesterday);
  }
  return { today, open };
}

export type DayLookup =
  | { kind: "open"; day: Day }
  | { kind: "not_open" }
  | { kind: "not_found" };

/** Same gate as openDays: outside local play the fixture day does not exist at all. */
export function findDay(
  content: ContentSet,
  dayId: string,
  clock: DayClock,
  allowFixture = false,
  pinFixture = false,
): DayLookup {
  const { open } = openDays(content, clock, allowFixture, pinFixture);
  const hit = open.find((d) => d.dayId === dayId);
  if (hit) return { kind: "open", day: hit };
  if (
    content.days.has(dayId) ||
    (allowFixture && content.fixture?.dayId === dayId)
  ) {
    return { kind: "not_open" };
  }
  return { kind: "not_found" };
}
