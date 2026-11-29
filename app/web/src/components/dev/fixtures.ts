import type {
  BatchPlan,
  EdgeRef,
  MascotVisual,
  NetworkVisualState,
  NeuronRef,
  RendererOptions,
  TierId,
} from "@hebbel/contracts";

/** Fixed fake data for the dev gallery. No real content, no answers. */
export const LAYERS = [7, 10, 10, 6, 3];

export const galleryOptions = (reducedMotion: boolean): RendererOptions => ({
  quality: "high",
  reducedMotion,
  orientation: "auto",
  devicePixelRatioCap: 2,
});

export function fakeNetwork(): NetworkVisualState {
  let edges = 0;
  for (let i = 1; i < LAYERS.length; i++)
    edges += (LAYERS[i - 1] ?? 0) * (LAYERS[i] ?? 0);
  const neurons = LAYERS.reduce((a, b) => a + b, 0);
  return {
    topology: { layers: LAYERS },
    edgeWeights: new Float32Array(edges).fill(0.1),
    neuronLevels: new Float32Array(neurons).fill(0.2),
    neuronTint: new Array<TierId | null>(neurons).fill(null),
    deadToday: [],
    inputs: new Array<TierId | null>(7).fill(null),
    loss: 2.31,
    epoch: 1,
  };
}

export const fakeMascot: MascotVisual = { stage: 2, mood: "awake" };

/** One route from the input for the given position (default 1) to the output. A dead end stops at layer 2. */
export function fakePlan(
  tier: TierId,
  deadEnd: boolean,
  position = 1,
): BatchPlan {
  const last = deadEnd ? 2 : LAYERS.length - 1;
  const path: NeuronRef[] = [];
  const activeEdges: EdgeRef[] = [];
  for (let layer = 0; layer <= last; layer++) {
    path.push({ layer, index: layer === 0 ? position - 1 : 1 });
    if (layer > 0)
      activeEdges.push({
        layer,
        from: layer === 1 ? position - 1 : 1,
        to: 1,
      });
  }
  return {
    position,
    tier,
    activeEdges,
    path,
    reachesOutput: !deadEnd,
    deadNeuron: deadEnd ? { layer: last, index: 1 } : null,
    weightDeltas: activeEdges.map((edge) => ({
      edge,
      from: 0.1,
      to: deadEnd ? 0.04 : 0.5,
    })),
    lossBefore: 2.31,
    lossAfter: deadEnd ? 2.59 : 1.9,
  };
}
