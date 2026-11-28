import { TIERS, type TierId } from "@hebbel/contracts";
import { isTierId } from "./tiers";

export const EMPTY_GLYPH = "·";
export const BATCH_COUNT = 7;

export interface ShareInput {
  /** Epoch or day number shown as #n. */
  epoch: number;
  /** Billions of parameters gained today. */
  gainedB: number;
  /** One entry per prompt; null for a prompt not yet answered. Unknown values show as empty. */
  tiers: readonly (TierId | null | undefined)[];
  mascotLine: string;
  lossFrom: number;
  lossTo: number;
}

function whole(n: number): number {
  return Number.isFinite(n) ? Math.max(0, Math.round(n)) : 0;
}
function lossStr(n: number): string {
  return Number.isFinite(n) ? n.toFixed(2) : "–";
}
/** Control characters and newlines are stripped so the line stays on one line. */
function oneLine(s: string): string {
  return s.replace(/\p{Cc}+/gu, " ").trim();
}

export function tierGlyphs(tiers: ShareInput["tiers"]): string[] {
  return Array.from({ length: BATCH_COUNT }, (_, i) => {
    const t = tiers[i];
    return isTierId(t) ? TIERS[t].glyph : EMPTY_GLYPH;
  });
}

/** The pasteable text. Never includes answers: only tiers, size, mascot and loss. */
export function buildShareText(input: ShareInput): string {
  const glyphs = tierGlyphs(input.tiers).join(" ");
  return [
    `HEBBEL #${whole(input.epoch)}  ${whole(input.gainedB)}B  ${glyphs}`,
    `mascot: ${oneLine(input.mascotLine)}`,
    `epoch ${whole(input.epoch)} · loss ${lossStr(input.lossFrom)} → ${lossStr(input.lossTo)}`,
  ].join("\n");
}
