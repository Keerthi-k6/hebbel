import type { TierId } from "@hebbel/contracts";
import type { ResultCardData } from "../ResultCard";
import type { ShareInput } from "../share-text";

/** Fixed fake data for the interface preview. Invented prompt, no accepted answers. */
export const PREVIEW_TIMER_TOTAL = 30;

export const PREVIEW_PROMPT = "Name a tool people use to track bugs in code.";

export const PREVIEW_STRIP: (TierId | null)[] = [
  "fine",
  "baseline",
  "emergent",
  null,
  null,
  null,
  null,
];

export const PREVIEW_SCORED: ResultCardData = {
  kind: "scored",
  tier: "emergent",
  display: "Example answer",
  explanation: "Fake explanation for the preview.",
  rarity: { sharePct: 4.2, estimated: true, top: [] },
};

export const PREVIEW_SHARE: ShareInput = {
  epoch: 3,
  gainedB: 9,
  tiers: ["fine", "baseline", "emergent", "frontier", "slop", "hall", "fine"],
  mascotLine: "Still learning.",
  lossFrom: 2.31,
  lossTo: 1.9,
};
