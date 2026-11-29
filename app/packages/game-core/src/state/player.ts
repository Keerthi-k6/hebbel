import {
  type DayId,
  type DayRecord,
  HISTORY_DAYS,
  type NetworkCache,
  type PlayerStateV1,
  type RoundInProgress,
} from "@hebbel/contracts";
import {
  applyBatch,
  createNetwork,
  fromCache,
  type NetworkState,
  planBatch,
  RULES_VERSION,
  rebuild,
  stageFor,
  startEpoch,
  toCache,
} from "../network";
import { PROMPTS_PER_ROUND } from "../round";
import {
  DEFAULT_GRACE_MINUTES,
  dayIdAt,
  daysBetween,
  isPlayableDay,
} from "./days";

// Sound is on by default for new players (D-048 Q2). It still starts only after
// the first tap; that is the audio module's rule, not a setting. A saved state
// keeps its stored value: there is no migration step, so only a state created
// new (no stored value) gets `true`.
export const DEFAULT_SETTINGS: PlayerStateV1["settings"] = {
  renderer: "auto",
  fastMode: false,
  reduceEffects: false,
  waitForContinue: true,
  sound: true,
};

export function freshState(sessionId: string, nowMs: number): PlayerStateV1 {
  return {
    version: 1,
    sessionId,
    createdAt: new Date(nowMs).toISOString(),
    history: [],
    cache: toCache(createNetwork()),
    totals: { pointsAllTime: 0, epochs: 0, stage: 0 },
    streak: { current: 0, best: 0, lastDayId: null },
    settings: { ...DEFAULT_SETTINGS },
  };
}

/** Epochs already folded into `base`. Needs no stored field: one epoch per history day. */
export function baseEpochs(state: PlayerStateV1): number {
  return state.totals.epochs - state.history.length;
}

/** Rebuilds the network from base and history. Exact apart from the quantised base. */
export function rebuildNetwork(state: PlayerStateV1): NetworkState {
  return rebuild(state.history, {
    base: state.base,
    baseEpoch: baseEpochs(state),
  });
}

/** Cache usable as is: right rules version, and it decodes to the right size. */
export function readCache(state: PlayerStateV1): NetworkState | null {
  const cache = state.cache;
  if (!cache || cache.rulesVersion !== RULES_VERSION) return null;
  try {
    return fromCache(cache, state.totals.epochs);
  } catch {
    return null;
  }
}

/** The network to draw: finished days from the cache, plus today's answers so far. */
export function networkFor(state: PlayerStateV1): NetworkState {
  const finished = readCache(state) ?? rebuildNetwork(state);
  const today = state.today;
  if (!today || state.history.some((d) => d.dayId === today.dayId)) {
    return finished;
  }
  let net = startEpoch(finished);
  today.results.forEach((r, i) => {
    if (!r) return;
    const tier = "timedOut" in r ? "hall" : r.tier;
    net = applyBatch(
      net,
      planBatch(today.dayId, i + 1, tier, net, RULES_VERSION),
    );
  });
  return net;
}

/** Fills in or repairs the cache so the next start-up is instant. */
export function withFreshCache(state: PlayerStateV1): PlayerStateV1 {
  if (readCache(state)) return state;
  return { ...state, cache: toCache(rebuildNetwork(state)) };
}

/** The day to play: an unfinished round still inside its grace window, else today. */
export function resolveActiveDay(
  state: PlayerStateV1,
  nowMs: number,
  graceMinutes: number = DEFAULT_GRACE_MINUTES,
): DayId {
  const t = state.today;
  if (
    t &&
    t.currentPosition <= PROMPTS_PER_ROUND &&
    isPlayableDay(t.dayId, nowMs, graceMinutes)
  ) {
    return t.dayId;
  }
  return dayIdAt(nowMs);
}

/**
 * Streak to show. It stays alive until a full UTC day is missed: if the last
 * finished day is the active day or the day before it, it counts; otherwise 0.
 */
export function effectiveStreak(
  state: PlayerStateV1,
  activeDay: DayId,
): number {
  const last = state.streak.lastDayId;
  if (!last) return 0;
  return daysBetween(last, activeDay) <= 1 ? state.streak.current : 0;
}

/**
 * Opens (or resumes) the round for `dayId`. A stored round for another day is
 * dropped: an unfinished round past its grace window earns no record and no streak.
 */
export function beginDay(state: PlayerStateV1, dayId: DayId): PlayerStateV1 {
  const last = state.history[state.history.length - 1];
  if (last && last.dayId >= dayId) {
    // Already played. Keep the finished round on screen if it is this day's.
    return state;
  }
  if (state.today?.dayId === dayId) return state;
  return {
    ...state,
    today: {
      dayId,
      results: Array.from({ length: PROMPTS_PER_ROUND }, () => null),
      currentPosition: 1,
    },
  };
}

type Result = NonNullable<RoundInProgress["results"][number]>;

function toRecord(today: RoundInProgress): DayRecord {
  const tiers: DayRecord["tiers"] = [];
  const timedOut: boolean[] = [];
  let points = 0;
  for (const r of today.results) {
    if (!r) throw new RangeError("round is not complete");
    if ("timedOut" in r) {
      // A timeout trains as a hallucination and scores nothing.
      tiers.push("hall");
      timedOut.push(true);
    } else {
      tiers.push(r.tier);
      timedOut.push(false);
      points += r.points;
    }
  }
  return { dayId: today.dayId, tiers, timedOut, points };
}

/** Moves the oldest days past 365 into the frozen base. One day per finish. */
function fold(
  history: DayRecord[],
  base: NetworkCache | undefined,
  epochsInBase: number,
): { history: DayRecord[]; base: NetworkCache | undefined; epochs: number } {
  const over = history.length - HISTORY_DAYS;
  if (over <= 0) return { history, base, epochs: epochsInBase };
  const folded = history.slice(0, over);
  const net = rebuild(folded, { base, baseEpoch: epochsInBase });
  return {
    history: history.slice(over),
    base: toCache(net),
    epochs: epochsInBase + over,
  };
}

function finishDay(state: PlayerStateV1, today: RoundInProgress) {
  const record = toRecord(today);
  const last = state.history[state.history.length - 1];
  if (last && last.dayId >= record.dayId) {
    throw new RangeError(`day ${record.dayId} is not after ${last.dayId}`);
  }
  const epochs = state.totals.epochs + 1;
  const folded = fold(
    [...state.history, record],
    state.base,
    baseEpochs(state),
  );
  const pointsAllTime = state.totals.pointsAllTime + record.points;
  const prev = state.streak;
  const current =
    prev.lastDayId && daysBetween(prev.lastDayId, record.dayId) === 1
      ? prev.current + 1
      : 1;
  const next: PlayerStateV1 = {
    ...state,
    history: folded.history,
    base: folded.base,
    totals: { pointsAllTime, epochs, stage: stageFor(pointsAllTime) },
    streak: {
      current,
      best: Math.max(prev.best, current),
      lastDayId: record.dayId,
    },
    today: { ...today, currentPosition: PROMPTS_PER_ROUND + 1 },
  };
  if (!next.base) delete next.base;
  // Replay from base and history, not from the quantised cache, so nothing drifts.
  return { ...next, cache: toCache(rebuildNetwork(next)) };
}

/**
 * Stores the answer for `position` of the round in progress. Save the result
 * after every call. The seventh answer finishes the day.
 */
export function recordAnswer(
  state: PlayerStateV1,
  position: number,
  result: Result,
): PlayerStateV1 {
  const today = state.today;
  if (!today) throw new RangeError("no round in progress");
  if (today.currentPosition > PROMPTS_PER_ROUND) {
    throw new RangeError("round is already finished");
  }
  if (position !== today.currentPosition) {
    throw new RangeError(
      `expected position ${today.currentPosition}, got ${position}`,
    );
  }
  const results = [...today.results];
  results[position - 1] = result;
  const updated: RoundInProgress = {
    ...today,
    results,
    currentPosition: position + 1,
  };
  if (position < PROMPTS_PER_ROUND) return { ...state, today: updated };
  return finishDay(state, updated);
}
