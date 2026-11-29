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
  onRouteLaid?(): void;
  onSignalArrived?(): void;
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
