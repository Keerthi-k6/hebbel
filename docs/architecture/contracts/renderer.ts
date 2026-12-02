/**
 * Draft contract: network model shared with renderers, and the SceneRenderer interface (ADR-003).
 * Game core computes everything here. Renderers only draw it.
 */
import type { TierId } from "./content";

export interface NetworkTopology {
  layers: number[]; // default [7, 10, 10, 6, 3]; layer 0 has one input neuron per prompt
}

/** A neuron is addressed by layer and index. */
export interface NeuronRef {
  layer: number;
  index: number;
}

export interface EdgeRef {
  layer: number; // the layer the edge enters (1..n-1)
  from: number; // index in layer - 1
  to: number; // index in layer
}

/** The route for one answer, planned deterministically from (dayId, position, tier, rulesVersion). */
export interface BatchPlan {
  position: number; // 1..7, also the input neuron index + 1
  tier: TierId;
  activeEdges: EdgeRef[]; // the route lit in the forward pass, wider for rarer tiers
  path: NeuronRef[]; // the single path the signal pixel travels, input to last reached neuron
  reachesOutput: boolean; // false for a hallucination: the path ends at a dead neuron
  deadNeuron: NeuronRef | null; // set for a hallucination
  weightDeltas: { edge: EdgeRef; from: number; to: number }[]; // applied in the backward pass
  lossBefore: number;
  lossAfter: number;
}

export interface NetworkVisualState {
  topology: NetworkTopology;
  edgeWeights: Float32Array; // 0..1, one per edge in layer-major order
  neuronLevels: Float32Array; // 0..1, one per neuron
  neuronTint: (TierId | null)[]; // last tier that strengthened each neuron
  deadToday: NeuronRef[];
  inputs: (TierId | null)[]; // 7 entries: tier shown on each input neuron today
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
  stage: 0 | 1 | 2 | 3 | 4; // init, tiny, small, large, frontier
  mood: MascotMood;
  evolving?: boolean; // play the evolution celebration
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
  // Contract change 4. Once per route segment, in order, before onRouteLaid. step is 0 to steps - 1, steps is at least 1
  // and equals the distinct layers with edges in plan.activeEdges. No spacing guarantee (reduced motion calls them together).
  // No calls after a cancel. No answer, tier or neuron data. A throwing hook must not stop the batch.
  onLayerLit?(step: number, steps: number): void;
  onRouteLaid?(): void; // forward pass step 1 finished
  onSignalArrived?(): void; // signal reached the mascot, or died at the dead neuron
  // Contract change 5. The connect-back pulse reaches one point of its reverse path: from the
  // mascot (a batch that reaches the output) or the dead neuron (a dead end) back to the input.
  // count is the number of points on the reverse path, at least 2. index is an integer from 0 to
  // count - 1, strictly increasing, at most once each; for a batch that reaches the output every
  // index is called, for a dead end the calls stop at the fizzle, so the last index is never
  // called. pan is a number from -1 to 1: the horizontal position of that point on screen, left
  // to right. A presentation hint for stereo placement, no game data; a renderer with no position
  // (no scene) passes 0. All calls come after onSignalArrived and before onBackwardDone. No
  // spacing guarantee (reduced motion calls them together). No calls after a cancel. No answer,
  // tier or neuron data. A throwing hook must not stop the batch.
  onTraceNode?(index: number, count: number, pan: number): void;
  // A dead end only: the pulse gives out. At most once, after the last onTraceNode and before
  // onTraceDone; never called when the batch reaches the output. The other rules of onTraceNode
  // apply (spacing, cancel, no data, throwing hook).
  onTraceFizzle?(): void;
  // The pulse has finished its run. Exactly once per batch that plays a trace, after every
  // onTraceNode and after any onTraceFizzle, and before onBackwardDone. The other rules of
  // onTraceNode apply (spacing, cancel, no data, throwing hook).
  onTraceDone?(): void;
  onBackwardDone?(): void; // weights updated on screen
}

export interface RendererOptions {
  quality: "high" | "low";
  reducedMotion: boolean;
  orientation: "auto" | "portrait" | "landscape"; // auto: portrait grows top to bottom
  devicePixelRatioCap: number; // 2
}

export interface SceneRenderer {
  readonly id: "canvas";
  mount(host: HTMLElement, options: RendererOptions): Promise<void>; // degrades to its own 2D tunnel without WebGL; rejects only when 2D canvas is unavailable
  resize(width: number, height: number, dpr: number): void;
  setNetwork(state: NetworkVisualState): void; // instant, no animation
  setMascot(mascot: MascotVisual): void;
  playBatch(plan: BatchPlan, hooks?: BatchHooks): Promise<void>; // route first, then signal, then backward pass
  playEpochEnd(summary: EpochSummary): Promise<void>;
  setSpeed(multiplier: number): void; // 1 normal, about 3 fast, very large to skip
  setQuality(quality: "high" | "low"): void;
  snapshot(): Promise<Blob>; // PNG for the share card
  onFrameStats?(
    callback: (stats: { fps: number; frameMs: number }) => void,
  ): void; // for the slow-frame fallback
  dispose(): void;
}

export type RendererFactory = () => Promise<SceneRenderer>; // each variant is a dynamic import
