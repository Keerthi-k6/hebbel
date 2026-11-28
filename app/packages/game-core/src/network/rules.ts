import type { TierId } from "@hebbel/contracts";

/** Bump when any training rule or the route planner changes. Cached networks with another version are rebuilt (ADR-008). */
export const RULES_VERSION = "1";
export const rulesVersion = RULES_VERSION;

export const START_LOSS = 2.31;
/** Seed for the starting edge weights. */
export const INIT_SEED = 777;

/** Edge growth: weight * EDGE_GAIN + EDGE_BASE, capped at 1. */
export const EDGE_GAIN = 0.55;
export const EDGE_BASE = 0.05;
/** Neuron growth: weight * NEURON_GAIN. */
export const NEURON_GAIN = 0.4;
/** A hallucination multiplies its route weights by this. */
export const HALL_DECAY = 0.4;

/** Number of parallel paths per tier, from the v7 demo. Hallucination stops at layer 2. */
export const PATHS: Record<TierId, number> = {
  hall: 2,
  slop: 1,
  baseline: 2,
  fine: 3,
  emergent: 5,
  frontier: 8,
};

/** Layer phase offsets (radians) used to place neurons on a ring, from the v7 demo. */
export const LAYER_PHASE = [0.3, 0.9, 0.2, 0.7, 0.1];

/** Last layer a hallucination reaches. */
export const HALL_LAST_LAYER = 2;

export const STAGE_AT = [0, 1, 500, 2000, 6000] as const;
