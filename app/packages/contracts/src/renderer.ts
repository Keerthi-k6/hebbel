import { z } from "zod";
import { TierIdSchema } from "./content";

export const NetworkTopologySchema = z.strictObject({
  layers: z.array(z.number().int().positive()).min(2),
});
export type NetworkTopology = z.infer<typeof NetworkTopologySchema>;
export const DEFAULT_TOPOLOGY: NetworkTopology = { layers: [7, 10, 10, 6, 3] };

export const NeuronRefSchema = z.strictObject({
  layer: z.number().int().nonnegative(),
  index: z.number().int().nonnegative(),
});
export type NeuronRef = z.infer<typeof NeuronRefSchema>;

export const EdgeRefSchema = z.strictObject({
  layer: z.number().int().positive(),
  from: z.number().int().nonnegative(),
  to: z.number().int().nonnegative(),
});
export type EdgeRef = z.infer<typeof EdgeRefSchema>;

export const BatchPlanSchema = z.strictObject({
  position: z.number().int().min(1).max(7),
  tier: TierIdSchema,
  activeEdges: z.array(EdgeRefSchema),
  path: z.array(NeuronRefSchema),
  reachesOutput: z.boolean(),
  deadNeuron: NeuronRefSchema.nullable(),
  weightDeltas: z.array(
    z.strictObject({ edge: EdgeRefSchema, from: z.number(), to: z.number() }),
  ),
  lossBefore: z.number().nonnegative(),
  lossAfter: z.number().nonnegative(),
});
export type BatchPlan = z.infer<typeof BatchPlanSchema>;

export interface NetworkVisualState {
  topology: NetworkTopology;
  edgeWeights: Float32Array;
  neuronLevels: Float32Array;
  neuronTint: (z.infer<typeof TierIdSchema> | null)[];
  deadToday: NeuronRef[];
  inputs: (z.infer<typeof TierIdSchema> | null)[];
  loss: number;
  epoch: number;
}

export type MascotMood =
  | "awake" // idle
  | "meh"
  | "sad" // signal lost
  | "sleep"
  | "happy" // joy and excited; the renderer reads the strength from the plan tier
  | "listen" // a prompt is open and the player is typing
  | "think" // the answer is being judged
  | "smug" // a confident answer, a common one
  | "dizzy" // hallucination
  | "dim"; // the dimmed signal-lost state

export interface MascotVisual {
  stage: 0 | 1 | 2 | 3 | 4;
  mood: MascotMood;
  evolving?: boolean;
}

export interface EpochSummary {
  epoch: number;
  lossStart: number;
  lossEnd: number;
  points: number;
  stageBefore: MascotVisual["stage"];
  stageAfter: MascotVisual["stage"];
}

export interface BatchHooks {
  /**
   * The route lights one segment (one layer to the next) at a time. Called once per segment,
   * in order, when that segment starts to light.
   * - `steps` is the number of segments lit for this batch, at least 1. It equals the number of
   *   distinct layers with edges in `plan.activeEdges` (smaller for a dead end).
   * - `step` runs from 0 to `steps - 1`, once each, strictly increasing.
   * - All calls come after `playBatch` starts and before `onRouteLaid`.
   * - Reduced motion, fast mode and a missing tunnel still make every call, in order. Do not
   *   assume any spacing between calls; they may arrive together.
   * - A cancelled batch (newer `setNetwork`, `playBatch` or `dispose`) makes no further calls.
   * - Carries no answer, tier or neuron data. The host already holds the `BatchPlan`.
   * - A hook that throws must not stop the batch. The renderer catches the error and carries on.
   */
  onLayerLit?(step: number, steps: number): void;
  onRouteLaid?(): void;
  onSignalArrived?(): void;
  /**
   * The connect-back pulse reaches one point of its reverse path. Points run from the mascot (a
   * batch that reaches the output) or from the dead neuron (a dead end) back to the input.
   * - `count` is the number of points on the reverse path, at least 2.
   * - `index` is an integer from 0 to `count - 1`, strictly increasing, at most once each. For a
   *   batch that reaches the output every index is called; for a dead end the calls stop at the
   *   fizzle, so the last index is never called.
   * - `pan` is a number from -1 to 1: the horizontal position of that point on screen, left to
   *   right. A presentation hint for stereo placement; it carries no game data. A renderer with
   *   no position (no scene) passes 0.
   * - All calls come after `onSignalArrived` and before `onBackwardDone`. Do not assume any
   *   spacing between calls; they may arrive together.
   * - A cancelled batch (newer `setNetwork`, `playBatch` or `dispose`) makes no further calls.
   * - Carries no answer, tier or neuron data. The host already holds the `BatchPlan`.
   * - A hook that throws must not stop the batch. The renderer catches the error and carries on.
   */
  onTraceNode?(index: number, count: number, pan: number): void;
  /**
   * A dead end only: the pulse gives out. At most once, after the last `onTraceNode` and before
   * `onTraceDone`; never called when the batch reaches the output. The other rules of
   * `onTraceNode` apply: no spacing guarantee, no calls after a cancel, no answer or tier data,
   * and a throwing hook must not stop the batch.
   */
  onTraceFizzle?(): void;
  /**
   * The pulse has finished its run. Exactly once per batch that plays a trace, after every
   * `onTraceNode` and after any `onTraceFizzle`, and before `onBackwardDone`. The other rules of
   * `onTraceNode` apply: no spacing guarantee, no calls after a cancel, no answer or tier data,
   * and a throwing hook must not stop the batch.
   */
  onTraceDone?(): void;
  onBackwardDone?(): void;
}

export interface RendererOptions {
  quality: "high" | "low";
  reducedMotion: boolean;
  orientation: "auto" | "portrait" | "landscape";
  devicePixelRatioCap: number;
}

export interface SceneRenderer {
  readonly id: "canvas";
  /** Degrades to its own 2D tunnel without WebGL. Rejects only when 2D canvas is unavailable. */
  mount(host: HTMLElement, options: RendererOptions): Promise<void>;
  resize(width: number, height: number, dpr: number): void;
  setNetwork(state: NetworkVisualState): void;
  setMascot(mascot: MascotVisual): void;
  playBatch(plan: BatchPlan, hooks?: BatchHooks): Promise<void>;
  playEpochEnd(summary: EpochSummary): Promise<void>;
  setSpeed(multiplier: number): void;
  setQuality(quality: "high" | "low"): void;
  snapshot(): Promise<Blob>;
  onFrameStats?(
    callback: (stats: { fps: number; frameMs: number }) => void,
  ): void;
  dispose(): void;
}

export type RendererFactory = () => Promise<SceneRenderer>;
