import type {
  BatchHooks,
  BatchPlan,
  MascotVisual,
  NetworkVisualState,
  SceneRenderer,
  TierId,
} from "@hebbel/contracts";
import { TIERS } from "@hebbel/contracts";
import {
  applyBatch,
  createNetwork,
  type NetworkState,
  planBatch,
  RULES_VERSION,
  stageFor,
  startEpoch,
  toVisualState,
} from "@hebbel/game-core";
import type { ResultCardData } from "../components/ResultCard";
import { TIER_MOOD } from "./director";

/**
 * The fly-through (D-067, the brief's Sample run row): seven scripted batches played through
 * the real renderer and the real result cards. It is a film, not a game: no controller, no
 * storage write, no API call, no points, no streak and no Hall of Fame entry. The batches are
 * computed here from a fixture network with `planBatch`, the same pure planner the game uses,
 * so the sample never touches the live day, the accepted answers or the player's state.
 *
 * The module copies the lab fixture shape (app/web/src/lab/fixtures.ts) but imports nothing
 * from the lab: the lab is dev-only and production code must not reach it.
 */

/** The sample's fixed day id: a real calendar date, never the live day. */
export const SAMPLE_DAY = "2026-11-30";

export interface SampleRound {
  prompt: string;
  answer: string;
  tier: TierId;
}

/**
 * The brief's first playable set (ops/design-brief-v9.md), with the design page's tiers for
 * those answers (docs/demo/hebbel-v9-design.html). Shown only in the fly-through; the brief
 * keeps the set out of the live prompts.
 */
export const SAMPLE_ROUNDS: readonly SampleRound[] = [
  { prompt: "Name a programming language.", answer: "Elm", tier: "frontier" },
  { prompt: "Name a vector database.", answer: "Qdrant", tier: "fine" },
  { prompt: "Name an AI benchmark.", answer: "GPQA", tier: "frontier" },
  {
    prompt: "Name a company that makes AI chips.",
    answer: "Cerebras",
    tier: "emergent",
  },
  {
    prompt: "Name an open-weight model family.",
    answer: "Qwen",
    tier: "baseline",
  },
  {
    prompt: "Name a developer tool that uses AI.",
    answer: "Zed",
    tier: "emergent",
  },
  {
    prompt: "Name a GPU programming framework.",
    answer: "Triton",
    tier: "frontier",
  },
];

/** The mascot the fly-through starts from, and the one it is set back to: quiet, dim, new. */
export const SAMPLE_START_MASCOT: MascotVisual = { stage: 0, mood: "sleep" };

/** The pause on each card before the next batch rolls in (estimate). */
export const SAMPLE_CARD_MS = 1600;

/**
 * The renderer speed that plays the rest of the fly-through at once: the same skip speed the
 * renderer's own skip checks use, far above any real playback rate.
 */
export const SAMPLE_SKIP_SPEED = 1_000_000;

function checkPosition(position: number): void {
  if (!Number.isInteger(position) || position < 1 || position > 7) {
    throw new RangeError("position must be 1 to 7");
  }
}

/** The quiet board the fly-through starts from: a fresh epoch, nothing learned yet. */
export function sampleStartNetwork(): NetworkState {
  return startEpoch(createNetwork());
}

/** The network as it stands before the batch at `position`: the script applied to the earlier ones. */
export function sampleNetworkBefore(position: number): NetworkState {
  checkPosition(position);
  let state = sampleStartNetwork();
  for (let p = 1; p < position; p++) {
    const round = SAMPLE_ROUNDS[p - 1] as SampleRound;
    state = applyBatch(
      state,
      planBatch(SAMPLE_DAY, p, round.tier, state, RULES_VERSION),
    );
  }
  return state;
}

export interface SampleBatch {
  position: number;
  prompt: string;
  answer: string;
  tier: TierId;
  plan: BatchPlan;
  before: NetworkVisualState;
  after: NetworkVisualState;
  card: ResultCardData;
}

/** The seven scripted batches, in order. Pure: every call gives the same plans and networks. */
export function sampleBatches(): SampleBatch[] {
  const batches: SampleBatch[] = [];
  let state = sampleStartNetwork();
  for (const [i, round] of SAMPLE_ROUNDS.entries()) {
    const position = i + 1;
    const plan = planBatch(
      SAMPLE_DAY,
      position,
      round.tier,
      state,
      RULES_VERSION,
    );
    const before = toVisualState(state);
    state = applyBatch(state, plan);
    batches.push({
      position,
      prompt: round.prompt,
      answer: round.answer,
      tier: round.tier,
      plan,
      before,
      after: toVisualState(state),
      // The card shows the sample answer and the tier; no judge ran, so no explanation.
      card: { kind: "scored", tier: round.tier, display: round.answer },
    });
  }
  return batches;
}

/** The state the board is set back to when the fly-through ends or is cut short. */
export interface SampleRestore {
  network: NetworkVisualState;
  mascot: MascotVisual;
}

export interface SampleRunOptions {
  /**
   * The state to restore when the run ends. Defaults to the quiet sample board itself; a
   * caller playing on a shared scene passes the player's own state here.
   */
  restore?: SampleRestore;
  /** The pause between a card and the next batch. Defaults to a real timer. */
  wait?: (ms: number) => Promise<void>;
  /** Called after `setNetwork(before)`, before the batch plays. */
  onBatch?: (batch: SampleBatch) => void;
  /** Called after the pull-out: the `after` network and the mascot are set, the card shows. */
  onCard?: (batch: SampleBatch, mascot: MascotVisual) => void;
  /** Called once after the restore, never when the run was aborted. */
  onDone?: () => void;
  /**
   * The renderer's hooks, passed straight through to every `playBatch`. The fly-through has
   * no sound of its own; a caller may observe the usual order through them.
   */
  hooks?: BatchHooks;
  /** True when the run should stop at the next chance and restore at once. */
  aborted?: () => boolean;
}

const defaultWait = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * Plays the seven batches through the renderer, in the game's own order: `setNetwork(before)`,
 * `playBatch(plan, hooks)`, then, only after the pull-out ended, `setNetwork(after)` and the
 * mascot, and the card. Renderer plays never overlap. At the end, and whenever the run is
 * aborted, the board is set back to the restore state. A null renderer plays the same script
 * without the scene, as the game's text mode does. Nothing here scores: no storage, no fetch,
 * no controller.
 */
export async function playSampleRun(
  renderer: SceneRenderer | null,
  options: SampleRunOptions = {},
): Promise<void> {
  const batches = sampleBatches();
  const restore: SampleRestore = options.restore ?? {
    // The quiet board itself: a fresh epoch, the first batch's before-state.
    network: toVisualState(sampleStartNetwork()),
    mascot: SAMPLE_START_MASCOT,
  };
  const wait = options.wait ?? defaultWait;
  const safe = (fn: () => void): void => {
    try {
      fn();
    } catch {
      // A failed renderer call never stops the fly-through.
    }
  };
  let total = 0;
  let aborted = false;
  for (const batch of batches) {
    if (options.aborted?.()) {
      aborted = true;
      break;
    }
    if (renderer) safe(() => renderer.setNetwork(batch.before));
    options.onBatch?.(batch);
    try {
      await renderer?.playBatch(batch.plan, options.hooks);
    } catch {
      // A failed play goes on to the card, as it does in the game.
    }
    if (options.aborted?.()) {
      aborted = true;
      break;
    }
    total += TIERS[batch.tier].points;
    const mascot: MascotVisual = {
      stage: stageFor(total),
      mood: TIER_MOOD[batch.tier],
    };
    if (renderer) {
      safe(() => renderer.setNetwork(batch.after));
      safe(() => renderer.setMascot(mascot));
    }
    options.onCard?.(batch, mascot);
    if (batch.position < batches.length) await wait(SAMPLE_CARD_MS);
  }
  // Whatever happened, the board goes back to what it was before the fly-through.
  if (renderer) {
    safe(() => renderer.setNetwork(restore.network));
    safe(() => renderer.setMascot(restore.mascot));
  }
  if (!aborted) options.onDone?.();
}

/**
 * Skip animation: the rest of the fly-through plays at the renderer's skip speed. The cards
 * keep their pause, so the script stays readable; only the waits shorten (the interface
 * handles that).
 */
export function skipSampleAnimation(renderer: SceneRenderer | null): void {
  try {
    renderer?.setSpeed(SAMPLE_SKIP_SPEED);
  } catch {
    // A renderer that refuses the speed still plays the fly-through.
  }
}
