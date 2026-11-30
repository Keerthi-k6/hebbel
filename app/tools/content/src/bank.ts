import { existsSync, readdirSync } from "node:fs";
import {
  type BankEntry,
  BankEntrySchema,
  type Day,
  DaySchema,
} from "@hebbel/contracts";
import { normalise } from "@hebbel/scoring";
import { ContentError, dirs, readJson, writeJsonInside } from "./paths.ts";

/** Typo variants per answer form, working value. */
export const MAX_TYPOS_PER_FORM = 4;

/** Adjacent swaps and single deletions of a normalised form (deterministic). */
export function typoVariants(norm: string): string[] {
  if (norm.length < 6) return [];
  const out: string[] = [];
  const mid = Math.floor(norm.length / 2);
  const swapAt = (i: number) =>
    norm.slice(0, i) + norm[i + 1] + norm[i] + norm.slice(i + 2);
  for (const i of [mid, 1, norm.length - 3]) {
    if (norm[i] !== norm[i + 1]) out.push(swapAt(i));
  }
  out.push(norm.slice(0, mid) + norm.slice(mid + 1));
  return [...new Set(out)].slice(0, MAX_TYPOS_PER_FORM);
}

/**
 * Pre-scores likely answers for each prompt: every display and alias, plus typo variants.
 * A variant that equals another answer's form is dropped, so the bank never mis-scores.
 */
export function buildBank(day: Day): BankEntry[] {
  const entries: BankEntry[] = [];
  for (const prompt of day.prompts) {
    const exact = new Map<string, string>(); // norm -> answer id
    for (const a of prompt.answers) {
      for (const form of [a.display, ...a.aliases]) {
        const n = normalise(form);
        if (n.ok && !exact.has(n.norm)) exact.set(n.norm, a.id);
      }
    }
    const tierOf = new Map(prompt.answers.map((a) => [a.id, a.tier]));
    const seen = new Set<string>();
    const push = (norm: string, answerId: string) => {
      if (seen.has(norm)) return;
      seen.add(norm);
      const tier = tierOf.get(answerId);
      if (!tier) return;
      entries.push(
        BankEntrySchema.parse({
          promptId: prompt.id,
          norm,
          outcome: { kind: "scored", tier, matchedAnswerId: answerId },
        }),
      );
    };
    for (const [norm, id] of exact) push(norm, id);
    for (const [norm, id] of exact) {
      for (const v of typoVariants(norm)) {
        const n = normalise(v);
        if (!n.ok || exact.has(n.norm)) continue;
        push(n.norm, id);
      }
    }
  }
  if (entries.length === 0) throw new ContentError("bank is empty");
  return entries;
}

/** Writes content/bank/<dayId>.json. Returns the path. */
export function writeBank(root: string, day: Day): string {
  const d = dirs(root);
  return writeJsonInside(d.bank, `${d.bank}/${day.dayId}.json`, buildBank(day));
}

/**
 * Banks every published day (content/days/). Refuses when nothing is published,
 * so a bank is never built from an empty or staging-only run (fail closed).
 */
export function bankPublished(root: string): string[] {
  const d = dirs(root);
  const files = existsSync(d.days)
    ? readdirSync(d.days)
        .filter((f) => f.endsWith(".json"))
        .sort()
    : [];
  if (files.length === 0) {
    throw new ContentError(
      "No published days to bank. Publish first (content:publish), then bank.",
    );
  }
  return files.map((f) =>
    writeBank(root, DaySchema.parse(readJson(`${d.days}/${f}`))),
  );
}
