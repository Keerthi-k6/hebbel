import {
  type BatchPlan,
  type DayId,
  type EdgeRef,
  type NeuronRef,
  TIERS,
  type TierId,
} from "@hebbel/contracts";
import { angDist, angleOf, edgeIndex, layoutOf } from "./layout";
import { hashString, seeded } from "./rng";
import { HALL_LAST_LAYER, PATHS } from "./rules";
import { edgeAfter } from "./rules-apply";
import type { NetworkState } from "./state";

/** Neurons chosen per layer, from the v7 demo. Layers past the table reuse the last entry. */
function countFor(layer: number, paths: number): number {
  const table = [
    1,
    paths,
    paths,
    Math.max(1, Math.round(paths * 0.6)),
    Math.min(3, Math.max(1, Math.round(paths / 3))),
  ];
  return table[Math.min(layer, table.length - 1)] as number;
}

/**
 * Plans the route for one answer. Pure: the same (dayId, position, tier, rulesVersion)
 * and the same state give the same plan. Seeded random only.
 */
export function planBatch(
  dayId: DayId,
  position: number,
  tier: TierId,
  state: NetworkState,
  rulesVersion: string,
): BatchPlan {
  const layout = layoutOf(state.topology);
  const info = TIERS[tier];
  if (!info) throw new RangeError(`unknown tier ${String(tier)}`);
  const inputs = layout.sizes[0] as number;
  if (!Number.isInteger(position) || position < 1 || position > inputs) {
    throw new RangeError(`position must be 1..${inputs}`);
  }
  const rnd = seeded(hashString(`${dayId}|${position}|${rulesVersion}`));
  const fail = tier === "hall";
  const lastLayer = layout.sizes.length - 1;
  const last = fail ? Math.min(HALL_LAST_LAYER, lastLayer) : lastLayer;
  const paths = PATHS[tier];

  const chosen: number[][] = [[position - 1]];
  for (let layer = 1; layer <= last; layer++) {
    const prev = chosen[layer - 1] as number[];
    const meanAngle =
      prev.reduce((s, k) => s + angleOf(layout, layer - 1, k), 0) / prev.length;
    const size = layout.sizes[layer] as number;
    const keyed = Array.from({ length: size }, (_, k) => ({
      k,
      key: angDist(angleOf(layout, layer, k), meanAngle) + rnd() * 1.1,
    })).sort((x, y) => x.key - y.key);
    chosen.push(
      keyed.slice(0, Math.min(size, countFor(layer, paths))).map((x) => x.k),
    );
  }

  const active: EdgeRef[] = [];
  const activeKeys = new Set<string>();
  const addEdge = (layer: number, from: number, to: number) => {
    const key = `${layer}:${from}:${to}`;
    if (activeKeys.has(key)) return;
    activeKeys.add(key);
    active.push({ layer, from, to });
  };
  const byDistance = (layer: number, ks: number[], target: number) =>
    ks
      .slice()
      .sort(
        (x, y) =>
          angDist(angleOf(layout, layer, x), target) -
          angDist(angleOf(layout, layer, y), target),
      );

  for (let layer = 1; layer <= last; layer++) {
    const from = chosen[layer - 1] as number[];
    const to = chosen[layer] as number[];
    const used = new Set<number>();
    for (const b of to) {
      const order = byDistance(layer - 1, from, angleOf(layout, layer, b));
      const links = paths >= 3 && order.length > 1 ? 2 : 1;
      for (let c = 0; c < links; c++) {
        const a = order[c] as number;
        addEdge(layer, a, b);
        used.add(a);
      }
    }
    for (const a of from) {
      if (used.has(a)) continue;
      const order = byDistance(layer, to, angleOf(layout, layer - 1, a));
      addEdge(layer, a, order[0] as number);
    }
  }

  const path: NeuronRef[] = [{ layer: 0, index: position - 1 }];
  let cur = position - 1;
  for (let layer = 1; layer <= last; layer++) {
    let cand = (chosen[layer] as number[]).filter((b) =>
      activeKeys.has(`${layer}:${cur}:${b}`),
    );
    if (cand.length === 0) cand = chosen[layer] as number[];
    cur = byDistance(layer, cand, angleOf(layout, layer - 1, cur))[0] as number;
    path.push({ layer, index: cur });
  }

  const weightDeltas = active.map((edge) => {
    const from = state.edgeWeights[edgeIndex(layout, edge)] as number;
    return { edge, from, to: edgeAfter(from, tier) };
  });
  const deadNeuron = fail ? (path[path.length - 1] as NeuronRef) : null;

  return {
    position,
    tier,
    activeEdges: active,
    path,
    reachesOutput: !fail,
    deadNeuron,
    weightDeltas,
    lossBefore: state.loss,
    lossAfter: state.loss * info.lossFactor,
  };
}
