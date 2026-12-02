import {
  PLAYER_STATE_KEY,
  type PlayerStateV1,
  PlayerStateV1Schema,
} from "@hebbel/contracts";
import type { StateStorage } from "@hebbel/game-core";

/**
 * The sound switch on the reading pages (UI v2 stage 5). The setting is the game's own
 * `settings.sound` in the stored player state; these pages only read and flip that one flag.
 * They never create a state: a device that has not played has no saved setting to change, so
 * the page bar shows no sound button there (the game's top bar owns first-time setup).
 */

function readStored(storage: StateStorage): PlayerStateV1 | null {
  try {
    const text = storage.getItem(PLAYER_STATE_KEY);
    if (text === null) return null;
    const parsed = PlayerStateV1Schema.safeParse(JSON.parse(text));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

/** The saved sound setting, or null when there is no valid saved state. Never throws. */
export function readSound(storage: StateStorage): boolean | null {
  return readStored(storage)?.settings.sound ?? null;
}

/**
 * Saves the sound setting into the stored state, checked against the contract schema
 * before it is written. False when there is no state, the state is invalid, or the
 * browser refuses the write; nothing is written then.
 */
export function writeSound(storage: StateStorage, on: boolean): boolean {
  const state = readStored(storage);
  if (!state) return false;
  const next = PlayerStateV1Schema.safeParse({
    ...state,
    settings: { ...state.settings, sound: on },
  });
  if (!next.success) return false;
  try {
    storage.setItem(PLAYER_STATE_KEY, JSON.stringify(next.data));
    return true;
  } catch {
    return false;
  }
}
