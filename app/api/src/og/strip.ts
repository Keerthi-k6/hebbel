import { TIER_IDS, TIERS, type TierId } from "@hebbel/contracts";

/** Squares on the strip: one per daily prompt. */
export const STRIP_LENGTH = 7;
const EMPTY = "none";
const EMPTY_COLOR = "#2a3140";

export type StripTier = TierId | null;

export interface StripInput {
  /** Epoch or day number shown as #n. */
  epoch: number;
  tiers: readonly StripTier[];
}

/**
 * Parses the `t` query value: seven comma-separated tier ids, "none" for an unanswered prompt.
 * Returns null on anything else. Only tier ids pass, so no free text can reach the image.
 */
export function parseTiers(raw: string | undefined): StripTier[] | null {
  if (!raw) return null;
  const parts = raw.split(",");
  if (parts.length !== STRIP_LENGTH) return null;
  const out: StripTier[] = [];
  for (const p of parts) {
    if (p === EMPTY) out.push(null);
    else if ((TIER_IDS as readonly string[]).includes(p)) out.push(p as TierId);
    else return null;
  }
  return out;
}

/** A whole number from 1 to 99999, else null. */
export function parseEpoch(raw: string | undefined): number | null {
  if (!raw || !/^\d{1,5}$/.test(raw)) return null;
  const n = Number(raw);
  return n >= 1 ? n : null;
}

/**
 * The share preview: the seven-square strip, the number and a small pixel mascot.
 * It takes tier ids and a number only, so answers cannot appear in it.
 * Sentence case, no remote fonts or images.
 */
export function renderStripSvg(input: StripInput): string {
  const squares = Array.from({ length: STRIP_LENGTH }, (_, i) => {
    const t = input.tiers[i] ?? null;
    const fill = t ? TIERS[t].color : EMPTY_COLOR;
    return `<rect x="${150 + i * 140}" y="270" width="110" height="110" fill="${fill}"/>`;
  }).join("");
  const n = Math.max(0, Math.trunc(input.epoch));
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 630" width="1200" height="630" role="img" aria-label="Hebbel number ${n}: a strip of seven squares and a pixel mascot" shape-rendering="crispEdges"><rect width="1200" height="630" fill="#05080a"/><text x="600" y="190" text-anchor="middle" font-family="monospace" font-size="96" font-weight="700" fill="#d7e3ff">HEBBEL #${n}</text>${squares}<rect x="540" y="430" width="120" height="120" fill="#7cf5c4"/><rect x="570" y="470" width="24" height="24" fill="#05080a"/><rect x="606" y="470" width="24" height="24" fill="#05080a"/></svg>`;
}
