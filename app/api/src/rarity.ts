import type { Prompt, RarityReveal } from "@hebbel/contracts";
import { getCounts } from "./storage/sessions";

/** An unlisted answer shows in a public top list only after this many distinct sessions. */
export const UNLISTED_TOP_MIN_SESSIONS = 3;

export const listedKey = (answerId: string): string => `a:${answerId}`;
export const unlistedKey = (norm: string): string => `n:${norm}`;

const pct = (n: number): number => Math.round(n * 1000) / 10;

/**
 * Rarity reveal. Before RARITY_MIN_SAMPLES distinct sessions it uses the content's estimated
 * shares and says so. `ownKey` is the player's answer key, or null (timeout: top answers only).
 * top[].display is the curated display for a listed answer, else the normalised answer.
 */
export async function buildRarity(
  db: D1Database,
  prompt: Prompt,
  minSamples: number,
  ownKey: string | null,
): Promise<RarityReveal> {
  const counts = await getCounts(
    db,
    prompt.id,
    UNLISTED_TOP_MIN_SESSIONS,
    ownKey,
  );
  const own = ownKey?.startsWith("a:")
    ? prompt.answers.find((a) => a.id === ownKey.slice(2))
    : undefined;
  if (counts.total < minSamples || counts.total === 0) {
    const top = [...prompt.answers]
      .sort((a, b) => b.estShare - a.estShare || a.id.localeCompare(b.id))
      .slice(0, 3)
      .map((a) => ({ display: a.display, pct: pct(a.estShare) }));
    return {
      estimated: true,
      sharePct: own ? pct(own.estShare) : null,
      top,
    };
  }
  const top: RarityReveal["top"] = [];
  for (const row of counts.top) {
    const display = row.norm.startsWith("a:")
      ? prompt.answers.find((a) => a.id === row.norm.slice(2))?.display
      : row.norm.slice(2);
    if (display) {
      top.push({
        display: display.slice(0, 60),
        pct: pct(row.sessions / counts.total),
      });
    }
  }
  return {
    estimated: false,
    sharePct: ownKey && counts.own > 0 ? pct(counts.own / counts.total) : null,
    top,
  };
}
