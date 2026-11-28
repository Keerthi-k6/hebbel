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
