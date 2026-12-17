import type { AcceptedAnswer, Day, Prompt } from "./content";

/** Valid fixtures shared by the contract tests. Each call returns a fresh object. */
export function answer(
  n: number,
  over: Partial<AcceptedAnswer> = {},
): AcceptedAnswer {
  return {
    id: `a${n}`,
    display: `Answer ${n}`,
    aliases: [`ans ${n}`],
    tier: "baseline",
    estShare: 0.05,
    sources: [{ url: "https://example.com/source" }],
    origin: "curated",
    ...over,
  };
}

export function prompt(
  position: 1 | 2 | 3 | 4 | 5 | 6 | 7,
  over: Partial<Prompt> = {},
): Prompt {
  return {
    id: `2026-12-01-${position}`,
    dayId: "2026-12-01",
    position,
    text: "Name a vector database",
    category: "tools",
    evergreen: true,
    accessible: position <= 2,
    answers: Array.from({ length: 12 }, (_, i) => answer(i + 1)),
    ...over,
  };
}

export function day(over: Partial<Day> = {}): Day {
  return {
    schemaVersion: 1,
    dayId: "2026-12-01",
    number: 1,
    status: "draft",
    contentVersion: "v1",
    prompts: [1, 2, 3, 4, 5, 6, 7].map((p) =>
      prompt(p as 1 | 2 | 3 | 4 | 5 | 6 | 7),
    ),
    createdBy: { pipelineVersion: "p1", models: ["fixture"] },
    ...over,
  };
}

export const uuid = "123e4567-e89b-42d3-a456-426614174000";

/** Phase 4 fixtures: account, sync, league and stats shapes. Each call returns a fresh object. */
export function dayRecord(dayId = "2026-12-01") {
  return {
    dayId,
    tiers: ["fine", "hall", "slop", "baseline", "emergent", "frontier", "fine"],
    timedOut: [false, true, false, false, false, false, false],
    points: 190,
  };
}

export function playerState() {
  return {
    version: 1,
    sessionId: uuid,
    createdAt: "2026-12-01T09:00:00Z",
    history: [dayRecord()],
    totals: { pointsAllTime: 190, epochs: 1, stage: 1 },
    streak: { current: 1, best: 1, lastDayId: "2026-12-01" },
    settings: {
      renderer: "auto",
      fastMode: false,
      reduceEffects: false,
      waitForContinue: false,
      sound: true,
    },
  };
}

export const inviteCode = "7M3QX0K9ZT";

export function meSignedIn() {
  return {
    signedIn: true,
    userId: "u_8f3a",
    methods: ["github"],
    createdAt: "2026-12-10T08:00:00Z",
  };
}

export function leagueSummary() {
  return {
    leagueId: "lg_42",
    name: "Tuesday club",
    inviteCode,
    memberCount: 3,
    role: "owner",
  };
}

export function standingsRow() {
  return {
    nickname: "Ada",
    points: 420,
    streak: 4,
    bestTier: "emergent",
    played: true,
    isYou: true,
  };
}

export function statsOpen() {
  return {
    dayClosed: false,
    dayId: "2026-12-01",
    players: 350,
    estimated: false,
    distribution: [
      { minPoints: 0, maxPoints: 99, count: 120 },
      { minPoints: 100, maxPoints: 199, count: 230 },
    ],
    percentile: 62.5,
  };
}

export function statsClosed() {
  return {
    ...statsOpen(),
    dayClosed: true,
    mostCommon: {
      "2026-12-01-1": [
        { display: "Answer 1", pct: 31 },
        { display: "Answer 2", pct: 12 },
      ],
    },
  };
}
