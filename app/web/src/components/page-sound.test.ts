import { PLAYER_STATE_KEY } from "@hebbel/contracts";
import { createMemoryStorage, freshState } from "@hebbel/game-core";
import { describe, expect, it } from "vitest";
import { readSound, writeSound } from "./page-sound";

const saved = (sound: boolean) => {
  const s = freshState(
    "11111111-1111-4111-8111-111111111111",
    Date.UTC(2026, 11, 3),
  );
  return JSON.stringify({ ...s, settings: { ...s.settings, sound } });
};

describe("the sound switch on the reading pages", () => {
  it("reads the saved setting", () => {
    expect(
      readSound(createMemoryStorage({ [PLAYER_STATE_KEY]: saved(true) })),
    ).toBe(true);
    expect(
      readSound(createMemoryStorage({ [PLAYER_STATE_KEY]: saved(false) })),
    ).toBe(false);
  });

  it("flips only the sound flag and keeps the rest of the state", () => {
    const storage = createMemoryStorage({ [PLAYER_STATE_KEY]: saved(true) });
    const before = JSON.parse(saved(true));
    expect(writeSound(storage, false)).toBe(true);
    const after = JSON.parse(storage.getItem(PLAYER_STATE_KEY) ?? "{}");
    expect(after.settings.sound).toBe(false);
    expect(after.sessionId).toBe(before.sessionId);
    expect({ ...after, settings: before.settings }).toEqual(before);
  });

  it("with no saved state it reads null and writes nothing (failure path)", () => {
    const storage = createMemoryStorage();
    expect(readSound(storage)).toBeNull();
    expect(writeSound(storage, true)).toBe(false);
    expect(storage.dump()).toEqual({});
  });

  it("a corrupt or invalid state is left alone (failure path)", () => {
    for (const bad of ["{not json", JSON.stringify({ version: 1 }), "null"]) {
      const storage = createMemoryStorage({ [PLAYER_STATE_KEY]: bad });
      expect(readSound(storage)).toBeNull();
      expect(writeSound(storage, true)).toBe(false);
      expect(storage.getItem(PLAYER_STATE_KEY)).toBe(bad);
    }
  });

  it("a refused write reports false instead of throwing (failure path)", () => {
    const storage = createMemoryStorage({ [PLAYER_STATE_KEY]: saved(true) });
    storage.setItem = () => {
      throw new Error("quota");
    };
    expect(writeSound(storage, false)).toBe(false);
  });
});
