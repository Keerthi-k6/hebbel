import type {
  BatchPlan,
  EdgeRef,
  EpochSummary,
  NetworkVisualState,
  NeuronRef,
  RendererOptions,
  TierId,
} from "@hebbel/contracts";

export const LAYERS = [7, 10, 10, 6, 3];

export const defaultOptions: RendererOptions = {
  quality: "high",
  reducedMotion: false,
  orientation: "auto",
  devicePixelRatioCap: 2,
};

export function makeState(
  overrides: Partial<NetworkVisualState> = {},
): NetworkVisualState {
  const topology = { layers: LAYERS };
  let edges = 0;
  for (let i = 1; i < LAYERS.length; i++)
    edges += (LAYERS[i - 1] ?? 0) * (LAYERS[i] ?? 0);
  const neurons = LAYERS.reduce((a, b) => a + b, 0);
  return {
    topology,
    edgeWeights: new Float32Array(edges).fill(0.1),
    neuronLevels: new Float32Array(neurons).fill(0.2),
    neuronTint: new Array<TierId | null>(neurons).fill(null),
    deadToday: [],
    inputs: new Array<TierId | null>(7).fill(null),
    loss: 2.31,
    epoch: 1,
    ...overrides,
  };
}

/** A plain route from input 1 through every layer to the output. Hallucination ends at layer 2. */
export function makePlan(
  tier: TierId = "fine",
  hallucination = false,
): BatchPlan {
  const last = hallucination ? 2 : LAYERS.length - 1;
  const path: NeuronRef[] = [];
  const activeEdges: EdgeRef[] = [];
  for (let layer = 0; layer <= last; layer++) {
    path.push({ layer, index: layer === 0 ? 0 : 1 });
    if (layer > 0)
      activeEdges.push({ layer, from: layer === 1 ? 0 : 1, to: 1 });
  }
  return {
    position: 1,
    tier,
    activeEdges,
    path,
    reachesOutput: !hallucination,
    deadNeuron: hallucination ? { layer: last, index: 1 } : null,
    weightDeltas: activeEdges.map((edge) => ({
      edge,
      from: 0.1,
      to: hallucination ? 0.04 : 0.5,
    })),
    lossBefore: 2.31,
    lossAfter: hallucination ? 2.59 : 1.9,
  };
}

export const epochSummary: EpochSummary = {
  epoch: 1,
  lossStart: 2.31,
  lossEnd: 1.2,
  points: 140,
  stageBefore: 2,
  stageAfter: 3,
};
