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

/** Backup slot for stored data from a newer version, one slot per version. */
export function newerVersionKey(version: number): string {
  return `${PLAYER_STATE_KEY}.v${version}`;
}

/** The version of stored text if it is newer than this app understands, else null. */
function newerVersion(text: string): number | null {
  try {
    const raw: unknown = JSON.parse(text);
    if (typeof raw !== "object" || raw === null) return null;
    const v = (raw as Record<string, unknown>).version;
    return Number.isInteger(v) && (v as number) > CURRENT_VERSION
      ? (v as number)
      : null;
  } catch {
    return null;
  }
}

export type LoadNotice =
  | "none"
  | "new-player"
  /**
   * Stored data could not be used. A copy sits under hebbel.state.corrupt, or under
   * hebbel.state.v<N> for data from a newer version. Show the player a notice.
   */
  | "corrupt-reset"
  /**
   * Stored data could not be used and the backup write failed, so no copy exists.
   * The old data stays in place until the first save overwrites it. Warn the
   * player, and consider holding off saving.
   */
  | "corrupt-unsaved"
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
 * Reads the stored state. Corrupt or unversioned data is backed up to
 * hebbel.state.corrupt, newer-version data to its own hebbel.state.v<N> slot, and
 * the player starts fresh. A bad cache is derived data, so it is rebuilt instead.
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
    const newer = newerVersion(text);
    const slot = newer === null ? CORRUPT_KEY : newerVersionKey(newer);
    try {
      storage.setItem(slot, text);
    } catch {
      // No backup, so leave the stored data alone. The player plays on a fresh
      // state in memory and the next successful save is the caller's call.
      return { state: fresh, notice: "corrupt-unsaved" };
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
