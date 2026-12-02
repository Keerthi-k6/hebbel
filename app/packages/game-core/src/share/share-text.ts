import { TIERS, type TierId } from "@hebbel/contracts";

export const STAGE_NAMES = [
  "init",
  "tiny",
  "small",
  "large",
  "frontier",
] as const;

export interface ShareInput {
  /** Day or epoch number shown after the hash. */
  number: number;
  /** One tier per prompt, in order. Tiers only, never answers. */
  tiers: readonly TierId[];
  mascotStage: 0 | 1 | 2 | 3 | 4;
  epoch: number;
  lossBefore: number;
  lossAfter: number;
}

/** Points for a day, always computed from tiers. */
export function pointsFor(tiers: readonly TierId[]): number {
  return tiers.reduce((sum, t) => sum + TIERS[t].points, 0);
}

/** First-version share text. Contains tier glyphs and numbers only, never answers. */
export function shareText(input: ShareInput): string {
  if (input.tiers.length !== 7) {
    throw new RangeError("a share needs exactly seven tiers");
  }
  const stage = STAGE_NAMES[input.mascotStage];
  if (stage === undefined) throw new RangeError("unknown mascot stage");
  for (const n of [
    input.number,
    input.epoch,
    input.lossBefore,
    input.lossAfter,
  ]) {
    if (!Number.isFinite(n))
      throw new RangeError("share numbers must be finite");
  }
  const glyphs = input.tiers.map((t) => TIERS[t].glyph).join(" ");
  return [
    `HEBBEL #${input.number}  ${pointsFor(input.tiers)}B  ${glyphs}`,
    `mascot: stage ${input.mascotStage} (${stage})`,
    `epoch ${input.epoch} · loss ${input.lossBefore.toFixed(2)} → ${input.lossAfter.toFixed(2)}`,
  ].join("\n");
}
