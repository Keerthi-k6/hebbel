import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Day } from "@hebbel/contracts";
import { day } from "@hebbel/contracts/src/fixtures.ts";
import { deriveRarity } from "./rarity.ts";
import type { Extract } from "./reader.ts";

export const tmpRoot = () => mkdtempSync(join(tmpdir(), "hebbel-content-"));

/** A valid day whose answers are all "Answer n" with source https://example.com/source. */
const TOPICS = [
  "vector database",
  "programming language",
  "web framework",
  "text editor",
  "cloud provider",
  "chatbot",
  "message queue",
];

/**
 * Raw popularity estimates for the fixture's 12 answers (an estimate): a
 * spread from common to rare. deriveRarity normalises them per prompt and
 * derives the tiers, so the fixture day is born consistent with the D-121
 * gate the way a drafted day now is.
 */
const FIXTURE_SHARES = [
  0.28, 0.15, 0.1, 0.08, 0.07, 0.06, 0.05, 0.05, 0.04, 0.04, 0.04, 0.04,
];

export const testDay = (over: Partial<Day> = {}): Day => {
  const d = day(over);
  d.prompts.forEach((p, i) => {
    p.text = `Name a ${TOPICS[i]}`;
    const rarity = deriveRarity(
      p.answers.map((a, n) => ({ ...a, estShare: FIXTURE_SHARES[n] ?? 0 })),
    );
    p.answers.forEach((a, n) => {
      const r = rarity[n];
      if (r === undefined)
        throw new Error("fixture: shares and answers diverged");
      a.tier = r.tier;
      a.estShare = r.estShare;
    });
  });
  return d;
};

export function pageMentioning(url: string, words: string[]): Extract {
  return {
    url,
    fetchedAt: "2026-11-28T00:00:00.000Z",
    ok: true,
    status: 200,
    text: words.join(" "),
    injection_suspected: false,
  };
}

export const allAnswersPage = () =>
  pageMentioning(
    "https://example.com/source",
    Array.from({ length: 12 }, (_, i) => `Answer ${i + 1}`),
  );
