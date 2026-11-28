import {
  type PlayerStateV1,
  TIER_IDS,
  TIERS,
  type TierId,
} from "@hebbel/contracts";
import { addDays } from "./days";
import { beginDay, freshState, recordAnswer } from "./player";

export const UUID = "123e4567-e89b-42d3-a456-426614174000";
export const START = Date.parse("2026-01-01T12:00:00Z");

/** Plays a whole day. Tiers vary by day and prompt so the history is not uniform. */
export function playDay(
  state: PlayerStateV1,
  dayId: string,
  seed = 0,
): PlayerStateV1 {
  let s = beginDay(state, dayId);
  for (let p = 1; p <= 7; p++) {
    const tier = TIER_IDS[(seed * 3 + p * 5) % 6] as (typeof TIER_IDS)[number];
    s = recordAnswer(
      s,
      p,
      (seed + p) % 11 === 0
        ? { timedOut: true }
        : { tier, display: "answer", points: TIERS[tier].points },
    );
  }
  return s;
}

const memo = new Map<number, Simulated>();

export interface Simulated {
  state: PlayerStateV1;
  /** Every finished day, including those folded into base. */
  all: { dayId: string; tiers: TierId[] }[];
}

/** Simulated run of `days` consecutive played days. Memoised: replays are slow. */
export function simulateAll(days: number): Simulated {
  const hit = memo.get(days);
  if (hit) return hit;
  let state = freshState(UUID, START);
  const all: Simulated["all"] = [];
  for (let i = 0; i < days; i++) {
    state = playDay(state, addDays("2026-01-01", i), i);
    const last = state.history[state.history.length - 1];
    if (last) all.push({ dayId: last.dayId, tiers: last.tiers });
  }
  const out = { state, all };
  memo.set(days, out);
  return out;
}

export function simulate(days: number): PlayerStateV1 {
  return simulateAll(days).state;
}

/** Slow tests replay hundreds of days. */
export const SLOW = 120_000;
