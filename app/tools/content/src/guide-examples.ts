import type { Day } from "@hebbel/contracts";
import { normalise } from "@hebbel/scoring";

/**
 * The guide example panel (app/web/src/layouts/site.ts, HOW_TO_PLAY_EXAMPLE) names
 * Pinecone and Qdrant, and the built-site leak check allowlists exactly those strings
 * (app/web/src/layouts/demo-build.test.ts, D-071). A live day that accepts either as
 * an answer would show the answer on the guide page before the day is played. These
 * are the scoring-normalised forms, so an alias matches too; guide-examples.test.ts
 * keeps this list and the web panel from drifting apart.
 */
export const GUIDE_EXAMPLE_ANSWERS = ["pinecone", "qdrant"] as const;

export interface GuideExampleClash {
  promptId: string;
  answerId: string;
  /** The display or alias that clashed. It normalises to a guide word, so it is already public copy. */
  form: string;
}

/**
 * Every answer in `day` whose display or alias normalises, with the scoring
 * `normalise`, to a guide example word. Pure: no I/O.
 */
export function findGuideExampleClash(day: Day): GuideExampleClash[] {
  const clashes: GuideExampleClash[] = [];
  for (const p of day.prompts) {
    for (const a of p.answers) {
      for (const form of [a.display, ...a.aliases]) {
        const n = normalise(form);
        if (
          n.ok &&
          (GUIDE_EXAMPLE_ANSWERS as readonly string[]).includes(n.norm)
        ) {
          clashes.push({ promptId: p.id, answerId: a.id, form });
        }
      }
    }
  }
  return clashes;
}
