import {
  PLAYER_STATE_KEY,
  type PlayerStateV1,
  PlayerStateV1Schema,
} from "@hebbel/contracts";
import { fromCache } from "../network";
import { CURRENT_VERSION, migrate } from "./migrate";
import { freshState, withFreshCache } from "./player";
import type { StateStorage } from "./storage";

export const CORRUPT_KEY = `${PLAYER_STATE_KEY}.corrupt`;

export type LoadNotice =
  | "none"
  | "new-player"
  /** Stored data could not be used. A copy sits under hebbel.state.corrupt. Show the player a notice. */
  | "corrupt-reset"
  /** The cache was missing, stale or unreadable and has been rebuilt from history. */
  | "cache-rebuilt";

export interface LoadResult {
  state: PlayerStateV1;
  notice: LoadNotice;
}

export interface LoadOptions {
  nowMs: number;
  /** Makes the anonymous session id. Pass `() => crypto.randomUUID()`. */
  newSessionId: () => string;
}

function parse(text: string): PlayerStateV1 {
  const migrated = migrate(JSON.parse(text), CURRENT_VERSION);
  // Strict contract schema; this also validates base and cache shapes.
  const state = PlayerStateV1Schema.parse(migrated);
  // The base cannot be rebuilt. If it does not decode, the state is unusable.
  if (state.base) {
    fromCache(state.base, state.totals.epochs - state.history.length);
  }
  return state;
}

/**
 * Reads the stored state. Corrupt, unversioned or newer-version data is backed up
 * and the player starts fresh. A bad cache is derived data, so it is rebuilt instead.
 */
export function loadState(
  storage: StateStorage,
  opts: LoadOptions,
): LoadResult {
  const text = storage.getItem(PLAYER_STATE_KEY);
  if (text === null) {
    return {
      state: freshState(opts.newSessionId(), opts.nowMs),
      notice: "new-player",
    };
  }
  let state: PlayerStateV1;
  try {
    state = parse(text);
  } catch {
    const fresh = freshState(opts.newSessionId(), opts.nowMs);
    try {
      storage.setItem(CORRUPT_KEY, text);
    } catch {
      // No backup, so leave the stored data alone. The player plays on a fresh
      // state in memory and the next successful save is the caller's call.
      return { state: fresh, notice: "corrupt-reset" };
    }
    saveState(storage, fresh);
    return { state: fresh, notice: "corrupt-reset" };
  }
  const repaired = withFreshCache(state);
  if (repaired === state) return { state, notice: "none" };
  saveState(storage, repaired);
  return { state: repaired, notice: "cache-rebuilt" };
}

/** Writes the state. Returns false if storage refused it (quota, blocked). */
export function saveState(
  storage: StateStorage,
  state: PlayerStateV1,
): boolean {
  try {
    storage.setItem(PLAYER_STATE_KEY, JSON.stringify(state));
    return true;
  } catch {
    return false;
  }
}
