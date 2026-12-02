import {
  type BatchPlan,
  type DayId,
  DEFAULT_TOPOLOGY,
  type NetworkCache,
  type NetworkTopology,
  type NetworkVisualState,
  type NeuronRef,
  TIERS,
  type TierId,
} from "@hebbel/contracts";
import { edgeIndex, layoutOf, neuronIndex } from "./layout";
import { planBatch } from "./plan";
import { seeded } from "./rng";
import { INIT_SEED, RULES_VERSION, START_LOSS } from "./rules";
import { edgeAfter, neuronAfter } from "./rules-apply";

/** The derived network. History is the source of truth; this is what replaying it gives. */
export interface NetworkState {
  topology: NetworkTopology;
  edgeWeights: Float32Array;
  neuronLevels: Float32Array;
  neuronTint: (TierId | null)[];
  /** Neurons that died today. Cleared when a new epoch starts. */
  deadToday: NeuronRef[];
  /** Tier shown on each input neuron today. Cleared when a new epoch starts. */
  inputs: (TierId | null)[];
  loss: number;
  /** Number of epochs started so far. */
  epoch: number;
}

export function createNetwork(
  topology: NetworkTopology = DEFAULT_TOPOLOGY,
): NetworkState {
  const layout = layoutOf(topology);
  const rnd = seeded(INIT_SEED);
  const edgeWeights = new Float32Array(layout.edgeCount);
  for (let i = 0; i < edgeWeights.length; i++) {
    edgeWeights[i] = 0.04 + rnd() * 0.06;
  }
  return {
    topology: { layers: [...topology.layers] },
    edgeWeights,
    neuronLevels: new Float32Array(layout.neuronCount),
    neuronTint: Array.from({ length: layout.neuronCount }, () => null),
    deadToday: [],
    inputs: Array.from({ length: layout.sizes[0] as number }, () => null),
    loss: START_LOSS,
    epoch: 0,
  };
}

function cloneState(state: NetworkState): NetworkState {
  return {
    topology: { layers: [...state.topology.layers] },
    edgeWeights: new Float32Array(state.edgeWeights),
    neuronLevels: new Float32Array(state.neuronLevels),
    neuronTint: [...state.neuronTint],
    deadToday: state.deadToday.map((n) => ({ ...n })),
    inputs: [...state.inputs],
    loss: state.loss,
    epoch: state.epoch,
  };
}

/** Starts a new epoch (one day): clears the daily marks and counts the epoch. */
export function startEpoch(state: NetworkState): NetworkState {
  const next = cloneState(state);
  next.deadToday = [];
  next.inputs = next.inputs.map(() => null);
  next.epoch += 1;
  return next;
}

/** Applies one planned batch. Returns a new state; the input is not changed. */
export function applyBatch(state: NetworkState, plan: BatchPlan): NetworkState {
  const layout = layoutOf(state.topology);
  const info = TIERS[plan.tier];
  if (!info) throw new RangeError(`unknown tier ${String(plan.tier)}`);
  if (plan.position < 1 || plan.position > (layout.sizes[0] as number)) {
    throw new RangeError("plan position is outside the input layer");
  }
  const next = cloneState(state);

  // Validate every edge first so a bad plan changes nothing.
  const segments = new Map<number, Set<number>>();
  const indices = plan.activeEdges.map((edge) => {
    const idx = edgeIndex(layout, edge);
    const nodes = segments.get(edge.layer) ?? new Set<number>();
    nodes.add(neuronIndex(layout, { layer: edge.layer - 1, index: edge.from }));
    nodes.add(neuronIndex(layout, { layer: edge.layer, index: edge.to }));
    segments.set(edge.layer, nodes);
    return idx;
  });
  if (plan.deadNeuron) neuronIndex(layout, plan.deadNeuron);

  for (const idx of new Set(indices)) {
    next.edgeWeights[idx] = edgeAfter(
      next.edgeWeights[idx] as number,
      plan.tier,
    );
  }
  if (plan.tier !== "hall") {
    // A neuron on two segments grows once per segment, as in the v7 demo.
    for (const nodes of segments.values()) {
      for (const n of nodes) {
        next.neuronLevels[n] = neuronAfter(
          next.neuronLevels[n] as number,
          plan.tier,
        );
        next.neuronTint[n] = plan.tier;
      }
    }
  }
  next.inputs[plan.position - 1] = plan.tier;
  if (plan.deadNeuron) next.deadToday.push({ ...plan.deadNeuron });
  next.loss = state.loss * info.lossFactor;
  return next;
}

/** One finished day: new epoch, then seven batches in order. */
export function applyDay(
  state: NetworkState,
  dayId: DayId,
  tiers: readonly TierId[],
  rulesVersion: string = RULES_VERSION,
): NetworkState {
  let next = startEpoch(state);
  tiers.forEach((tier, i) => {
    next = applyBatch(next, planBatch(dayId, i + 1, tier, next, rulesVersion));
  });
  return next;
}

export interface RebuildOptions {
  /** Frozen snapshot of days folded out of history (ADR-008). Quantised, so rebuilds from it are close, not exact. */
  base?: NetworkCache;
  /** Epochs already inside the base. */
  baseEpoch?: number;
  rulesVersion?: string;
}

/** Replays history into the same state as applying the days one by one. */
export function rebuild(
  history: readonly { dayId: DayId; tiers: readonly TierId[] }[],
  options: RebuildOptions = {},
): NetworkState {
  let state = options.base
    ? fromCache(options.base, options.baseEpoch ?? 0)
    : createNetwork();
  for (const day of history) {
    state = applyDay(state, day.dayId, day.tiers, options.rulesVersion);
  }
  return state;
}

export function toVisualState(state: NetworkState): NetworkVisualState {
  return {
    topology: { layers: [...state.topology.layers] },
    edgeWeights: new Float32Array(state.edgeWeights),
    neuronLevels: new Float32Array(state.neuronLevels),
    neuronTint: [...state.neuronTint],
    deadToday: state.deadToday.map((n) => ({ ...n })),
    inputs: [...state.inputs],
    loss: state.loss,
    epoch: state.epoch,
  };
}

function quantise(values: Float32Array): string {
  let bin = "";
  for (const v of values) {
    bin += String.fromCharCode(Math.round(Math.min(1, Math.max(0, v)) * 255));
  }
  return btoa(bin);
}

function dequantise(text: string, length: number): Float32Array {
  const bin = atob(text);
  if (bin.length !== length) {
    throw new RangeError("cache size does not match the topology");
  }
  const out = new Float32Array(length);
  for (let i = 0; i < length; i++) out[i] = bin.charCodeAt(i) / 255;
  return out;
}

/** Cache copy for storage: one byte per weight, base64. Tints and the daily marks are not stored. */
export function toCache(state: NetworkState): NetworkCache {
  return {
    rulesVersion: RULES_VERSION,
    topology: [...state.topology.layers],
    edgeWeightsQ: quantise(state.edgeWeights),
    neuronLevelsQ: quantise(state.neuronLevels),
    loss: state.loss,
  };
}

/** Reads a cache or base snapshot. Throws RangeError if its shape is wrong. */
export function fromCache(cache: NetworkCache, epoch = 0): NetworkState {
  const topology = { layers: [...cache.topology] };
  const layout = layoutOf(topology);
  return {
    topology,
    edgeWeights: dequantise(cache.edgeWeightsQ, layout.edgeCount),
    neuronLevels: dequantise(cache.neuronLevelsQ, layout.neuronCount),
    neuronTint: Array.from({ length: layout.neuronCount }, () => null),
    deadToday: [],
    inputs: Array.from({ length: layout.sizes[0] as number }, () => null),
    loss: cache.loss,
    epoch,
  };
}
