import {
  PLAYER_STATE_KEY,
  type PlayerStateV1,
  PlayerStateV1Schema,
  type TierId,
} from "@hebbel/contracts";
import {
  createLocalStorageAdapter,
  createMemoryStorage,
  type StateStorage,
} from "@hebbel/game-core";

export interface SavedTotals {
  pointsAllTime: number;
  stage: 0 | 1 | 2 | 3 | 4;
  reduceEffects: boolean;
}

const NONE: SavedTotals = { pointsAllTime: 0, stage: 0, reduceEffects: false };

/**
 * The stored player state, validated with the contract schema. Null when missing or
 * corrupt. Never throws: the recap reads it for the personal best and the round's
 * answers, and both treat null as a new player.
 */
export function readState(storage: StateStorage): PlayerStateV1 | null {
  try {
    const text = storage.getItem(PLAYER_STATE_KEY);
    if (text === null) return null;
    const parsed = PlayerStateV1Schema.safeParse(JSON.parse(text));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

/** The totals the controller saved. Never throws: a missing or bad entry reads as a new player. */
export function readTotals(storage: StateStorage): SavedTotals {
  const state = readState(storage);
  if (!state) return NONE;
  const { totals, settings } = state;
  return {
    pointsAllTime: totals.pointsAllTime,
    stage: totals.stage,
    reduceEffects: settings.reduceEffects,
  };
}

/** localStorage when the browser allows it, else memory (private mode, blocked storage). */
export function browserStorage(
  get: () => StateStorage = () => window.localStorage,
): StateStorage {
  try {
    return createLocalStorageAdapter(get());
  } catch {
    return createMemoryStorage();
  }
}

/** Tier points are fixed by the tiers table, so the strip is enough to add up today. */
export function sumPoints(
  strip: readonly (TierId | "timeout" | null)[],
  pointsOf: (tier: TierId) => number,
): number {
  let total = 0;
  for (const t of strip) if (t && t !== "timeout") total += pointsOf(t);
  return total;
}
