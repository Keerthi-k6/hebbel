import type {
  BatchPlan,
  EpochSummary,
  NetworkVisualState,
  TierId,
} from "@hebbel/contracts";
import { TIERS } from "@hebbel/contracts";
import {
  applyBatch,
  createNetwork,
  type NetworkState,
  planBatch,
  RULES_VERSION,
  stageFor,
  startEpoch,
  toVisualState,
} from "@hebbel/game-core";
import type { ResultCardData } from "../components";
import type { ShareInput } from "../components/share-text";

/**
 * Fixed fixtures for the dev lab. Invented prompts, no accepted answers, no real content, no
 * randomness: every load gives the same seeds, plans and networks.
 */
export const LAB_DAY = "2026-01-05";
export const LAB_MODEL_B = 600;
export const BATCHES = 7;
export const PROMPT_SECONDS = 25;

export const LAB_PROMPTS: readonly string[] = [
  "Name a tool people use to track bugs in code.",
  "Name a file format for storing settings.",
  "Name a way to store the same program in a small box.",
  "Name something a compiler checks before it runs.",
  "Name a tool that keeps a history of code changes.",
  "Name a kind of test that runs the whole app.",
  "Name a place where code is built on every push.",
];

/** What "scripted" plays at each position: a spread of tiers, fixed. */
export const TIER_SCRIPT: readonly TierId[] = [
  "baseline",
  "fine",
  "hall",
  "emergent",
  "slop",
  "frontier",
  "fine",
];

export type TierChoice = TierId | "scripted";

export function checkPosition(position: number): void {
  if (!Number.isInteger(position) || position < 1 || position > BATCHES) {
    throw new RangeError(`position must be 1 to ${BATCHES}`);
  }
}

export function scriptedTier(position: number): TierId {
  checkPosition(position);
  return TIER_SCRIPT[position - 1] as TierId;
}

/** The dead end is a hallucination: the route stops short and a neuron dies. */
export function tierFor(
  position: number,
  choice: TierChoice,
  deadEnd: boolean,
): TierId {
  if (deadEnd) return "hall";
  return choice === "scripted" ? scriptedTier(position) : choice;
}

/** The network as it stands before the batch at `position`: the script applied to earlier ones. */
export function networkBefore(position: number): NetworkState {
  checkPosition(position);
  let state = startEpoch(createNetwork());
  for (let p = 1; p < position; p++) {
    state = applyBatch(
      state,
      planBatch(LAB_DAY, p, scriptedTier(p), state, RULES_VERSION),
    );
  }
  return state;
}

export interface LabBatch {
  position: number;
  tier: TierId;
  plan: BatchPlan;
  before: NetworkVisualState;
  after: NetworkVisualState;
}

export function labBatch(position: number, tier: TierId): LabBatch {
  const before = networkBefore(position);
  const plan = planBatch(LAB_DAY, position, tier, before, RULES_VERSION);
  return {
    position,
    tier,
    plan,
    before: toVisualState(before),
    after: toVisualState(applyBatch(before, plan)),
  };
}

export function labNetwork(position: number): NetworkVisualState {
  return toVisualState(networkBefore(position));
}

/** Tiers for the status strip: the script for earlier positions, then the one just played. */
export function stripAt(
  position: number,
  played: TierId | null,
): (TierId | null)[] {
  return Array.from({ length: BATCHES }, (_, i) => {
    if (i + 1 < position) return scriptedTier(i + 1);
    return i + 1 === position ? played : null;
  });
}

export function pointsOf(strip: readonly (TierId | null)[]): number {
  return strip.reduce<number>((n, t) => n + (t ? TIERS[t].points : 0), 0);
}

export function epochSummary(): EpochSummary {
  const start = networkBefore(1);
  let state = start;
  for (let p = 1; p <= BATCHES; p++) {
    state = applyBatch(
      state,
      planBatch(LAB_DAY, p, scriptedTier(p), state, RULES_VERSION),
    );
  }
  return {
    epoch: state.epoch,
    lossStart: start.loss,
    lossEnd: state.loss,
    points: pointsOf(TIER_SCRIPT),
    stageBefore: stageFor(LAB_MODEL_B),
    stageAfter: stageFor(LAB_MODEL_B + pointsOf(TIER_SCRIPT)),
  };
}

export function cardFor(tier: TierId): ResultCardData {
  return {
    kind: "scored",
    tier,
    display: "Example answer",
    explanation: "Fixture text, not a real explanation.",
    rarity: { sharePct: 4.2, estimated: true, top: [] },
  };
}

export const LAB_SHARE: ShareInput = {
  epoch: 3,
  gainedB: pointsOf(TIER_SCRIPT),
  tiers: TIER_SCRIPT,
  mascotLine: "Still learning.",
  lossFrom: 2.31,
  lossTo: 1.9,
};
