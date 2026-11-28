import type { EdgeRef, NetworkTopology, NeuronRef } from "@hebbel/contracts";
import { LAYER_PHASE } from "./rules";

export interface Layout {
  sizes: number[];
  neuronCount: number;
  edgeCount: number;
  /** First flat neuron index of each layer. */
  neuronOffset: number[];
  /** First flat edge index of each layer (index 0 unused: layer 0 has no incoming edges). */
  edgeOffset: number[];
}

export function layoutOf(topology: NetworkTopology): Layout {
  const sizes = topology.layers;
  if (sizes.length < 2 || sizes.some((n) => !Number.isInteger(n) || n < 1)) {
    throw new RangeError("topology needs at least two layers of positive size");
  }
  const neuronOffset: number[] = [];
  const edgeOffset: number[] = [0];
  let neurons = 0;
  let edges = 0;
  sizes.forEach((size, layer) => {
    neuronOffset.push(neurons);
    neurons += size;
    if (layer > 0) {
      edgeOffset.push(edges);
      edges += (sizes[layer - 1] as number) * size;
    }
  });
  return {
    sizes,
    neuronCount: neurons,
    edgeCount: edges,
    neuronOffset,
    edgeOffset,
  };
}

export function neuronIndex(layout: Layout, ref: NeuronRef): number {
  const size = layout.sizes[ref.layer];
  if (size === undefined || ref.index >= size) {
    throw new RangeError(
      `neuron ${ref.layer}:${ref.index} is outside the topology`,
    );
  }
  return (layout.neuronOffset[ref.layer] as number) + ref.index;
}

export function edgeIndex(layout: Layout, ref: EdgeRef): number {
  const size = layout.sizes[ref.layer];
  const prev = layout.sizes[ref.layer - 1];
  if (
    size === undefined ||
    prev === undefined ||
    ref.layer < 1 ||
    ref.from >= prev ||
    ref.to >= size
  ) {
    throw new RangeError(
      `edge ${ref.layer}:${ref.from}>${ref.to} is outside the topology`,
    );
  }
  return (layout.edgeOffset[ref.layer] as number) + ref.from * size + ref.to;
}

/** Angle of a neuron on its layer ring. */
export function angleOf(layout: Layout, layer: number, index: number): number {
  const size = layout.sizes[layer] as number;
  return (LAYER_PHASE[layer] ?? 0) + (2 * Math.PI * index) / size;
}

export function angDist(a: number, b: number): number {
  const full = 2 * Math.PI;
  const d = Math.abs(a - b) % full;
  return d > Math.PI ? full - d : d;
}
