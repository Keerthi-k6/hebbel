/**
 * Draft contract: player state in localStorage under the key "hebbel.state" (ADR-008).
 * The tier history is the source of truth. The network cache can always be rebuilt from it.
 */
import type { DayId, TierId } from "./content";

export interface DayRecord {
  dayId: DayId;
  tiers: TierId[]; // 7 entries, in prompt order; a timeout is stored as "hall" with timedOut flag below
  timedOut: boolean[]; // 7 entries
  points: number;
}

export interface NetworkCache {
  rulesVersion: string; // training rules version; a mismatch triggers a rebuild
  topology: number[]; // e.g. [7, 10, 10, 6, 3]
  edgeWeightsQ: string; // base64 of one byte per edge (weight * 255, rounded)
  neuronLevelsQ: string; // base64 of one byte per neuron
  loss: number;
}

export interface RoundInProgress {
  dayId: DayId;
  results: ({ tier: TierId; display: string | null; points: number } | { timedOut: true } | null)[]; // 7 slots
  currentPosition: number; // 1..7, or 8 when finished
}

export interface PlayerStateV1 {
  version: 1;
  sessionId: string; // anonymous UUID made in the browser
  createdAt: string;
  history: DayRecord[]; // last 365 days
  base?: NetworkCache; // frozen snapshot of everything older than 365 days
  cache?: NetworkCache; // derived, rebuildable
  totals: { pointsAllTime: number; epochs: number; stage: 0 | 1 | 2 | 3 | 4 };
  streak: { current: number; best: number; lastDayId: DayId | null };
  today?: RoundInProgress;
  account?: { userId: string; syncedAt: string | null }; // reserved for optional sign-in (ADR-013); unused in Phase 1
  settings: {
    renderer: "auto" | "canvas"; // a stored "pixi" or "three" reads as "auto"
    fastMode: boolean;
    reduceEffects: boolean;
    waitForContinue: boolean;
    sound: boolean;
  };
}

/** Challenge link fragment: "#c=" + base64url(JSON.stringify(ChallengePayload)). Never contains answers. */
export interface ChallengePayload {
  v: 1;
  d: DayId;
  t: (0 | 1 | 2 | 3 | 4 | 5)[]; // tier indexes, 7 entries
  s: number; // points for the day
}
