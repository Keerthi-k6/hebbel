import { TIERS, type TierId } from "@hebbel/contracts";
import { EDGE_BASE, EDGE_GAIN, HALL_DECAY, NEURON_GAIN } from "./rules";

/** New edge weight after one batch of this tier. Always within 0..1. */
export function edgeAfter(weight: number, tier: TierId): number {
  if (tier === "hall") return weight * HALL_DECAY;
  return Math.min(1, weight + TIERS[tier].weight * EDGE_GAIN + EDGE_BASE);
}

/** New neuron level after one batch of this tier (hallucinations leave neurons alone). */
export function neuronAfter(level: number, tier: TierId): number {
  if (tier === "hall") return level;
  return Math.min(1, level + TIERS[tier].weight * NEURON_GAIN);
}
