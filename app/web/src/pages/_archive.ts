/**
 * The archive only ever shows closed days (ADR-014). An open day never reaches HTML.
 *
 * The pages stay STATIC (the build-time choice): the loader reads the published days
 * at build, `selectClosedDays` runs at build with the build day, and `getStaticPaths`
 * only ever sees the closed list. A page built for a day is permanently closed — a
 * day id only moves forward — so the selection is leak-free by construction. The
 * trade-off is staleness: a day that closes after a build appears at the next deploy,
 * bounded by the batch cadence (the site deploys with each published batch). A Worker
 * endpoint would be always-fresh but adds API surface; it is the follow-up if instant
 * archival is wanted.
 */
import { DaySchema } from "@hebbel/contracts";
import { isStaticDemo } from "../layouts/demo";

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
  /** The day pipeline's why, shown once under the prompt, never per answer. */
  explanation?: string;
  answers: readonly ArchiveAnswer[];
}

export interface ArchiveDay {
  dayId: string;
  number: number;
  prompts: readonly ArchivePrompt[];
}

const DAY_ID = /^\d{4}-\d{2}-\d{2}$/;

/**
 * The rare-gem mark. The day files carry no gem flag, so the archive derives it from
 * the rarity tier: a frontier answer is the rarest the game scores, so it is the gem.
 */
const GEM_TIER = "frontier";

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

/**
 * Maps one published day file to the archive's shape, validated against the day
 * contract. Answers come out sorted by estimated share, descending (ties keep the
 * file's order). Null for anything that is not a published day: a draft, a
 * quarantined day, or a file that fails the schema never reaches the archive.
 */
export function dayToArchive(raw: unknown): ArchiveDay | null {
  const parsed = DaySchema.safeParse(raw);
  if (!parsed.success || parsed.data.status !== "published") return null;
  const day = parsed.data;
  return {
    dayId: day.dayId,
    number: day.number,
    prompts: day.prompts.map((p) => ({
      position: p.position,
      text: p.text,
      explanation: p.explanation,
      answers: p.answers
        .map((a) => ({
          display: a.display,
          estShare: a.estShare,
          gem: a.tier === GEM_TIER,
          sourceUrl: a.sources[0]?.url,
        }))
        .sort((a, b) => b.estShare - a.estShare),
    })),
  };
}

/**
 * The published days' text, inlined at build time by Vite's glob. The call must stay
 * a literal `import.meta.glob` — Vite rewrites exactly that call, so it cannot be
 * aliased or wrapped. Raw and eager: the day files' text is part of the build, never
 * fetched at runtime, so no API serves archive data.
 */
const DAY_FILES: readonly string[] = Object.values(
  import.meta.glob<string>("../../../../content/days/*.json", {
    query: "?raw",
    import: "default",
    eager: true,
  }),
);

/**
 * The closed days, newest first, from the published days in `content/days/`. The
 * static demo build ships the fixture day's answers only (the flagged ADR-012
 * exception), so it gets no archive. A file that fails to parse or fails the day
 * contract is dropped, not fatal: the content pipeline is the gate, the archive
 * renders what survived it.
 */
export function loadClosedDays(now: Date = new Date()): ArchiveDay[] {
  if (isStaticDemo(import.meta.env)) return [];
  const days: ArchiveDay[] = [];
  for (const text of DAY_FILES) {
    let raw: unknown;
    try {
      raw = JSON.parse(text);
    } catch {
      continue;
    }
    const day = dayToArchive(raw);
    if (day) days.push(day);
  }
  return selectClosedDays(days, todayId(now));
}
