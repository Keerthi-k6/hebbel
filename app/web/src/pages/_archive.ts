/**
 * The archive only ever shows closed days (ADR-014). An open day never reaches HTML.
 * Pure selection plus a loader. No closed-day source is wired yet: the content pipeline
 * has not marked days as closed, so the loader returns none and the archive says so.
 */
export interface ArchiveAnswer {
  display: string;
  /** Estimated share of players, 0 to 1. An estimate. */
  estShare: number;
  gem: boolean;
  explanation?: string;
  sourceUrl?: string;
}

export interface ArchivePrompt {
  position: number;
  text: string;
  answers: readonly ArchiveAnswer[];
}

export interface ArchiveDay {
  dayId: string;
  number: number;
  prompts: readonly ArchivePrompt[];
}

const DAY_ID = /^\d{4}-\d{2}-\d{2}$/;

/** Days strictly before today's day id, newest first. Today and later are open, so they are dropped. */
export function selectClosedDays(
  days: readonly ArchiveDay[],
  todayId: string,
): ArchiveDay[] {
  if (!DAY_ID.test(todayId)) return [];
  return days
    .filter((d) => DAY_ID.test(d.dayId) && d.dayId < todayId)
    .sort((a, b) => (a.dayId < b.dayId ? 1 : -1));
}

/** Only http and https links are rendered. */
export function safeSourceUrl(raw: string | undefined): string | null {
  if (!raw) return null;
  try {
    const u = new URL(raw);
    return u.protocol === "https:" || u.protocol === "http:" ? u.href : null;
  } catch {
    return null;
  }
}

/** Today as a day id in UTC. The real reset offset belongs to the content pipeline. */
export function todayId(now: Date = new Date()): string {
  return now.toISOString().slice(0, 10);
}

/** No source of closed days yet (see the note above). */
export function loadClosedDays(now: Date = new Date()): ArchiveDay[] {
  return selectClosedDays([], todayId(now));
}
