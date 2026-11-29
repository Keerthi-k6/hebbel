import { PLAYER_STATE_KEY } from "@hebbel/contracts";
import { describe, expect, it } from "vitest";
import { beginDay, freshState, recordAnswer, resolveActiveDay } from "./player";
import { createMemoryStorage } from "./storage";
import { CORRUPT_KEY, loadState, newerVersionKey, saveState } from "./store";
import { SLOW, START, simulate, UUID } from "./testing";

const opts = { nowMs: START, newSessionId: () => UUID };

describe("store", () => {
  it("starts a new player when nothing is stored", () => {
    const r = loadState(createMemoryStorage(), opts);
    expect(r.notice).toBe("new-player");
    expect(r.state.history).toEqual([]);
  });

  it("round-trips a state", () => {
    const storage = createMemoryStorage();
    const s = simulate(4);
    expect(saveState(storage, s)).toBe(true);
    const r = loadState(storage, opts);
    expect(r.notice).toBe("none");
    expect(r.state).toEqual(s);
  });

  it("resumes mid-round at the right prompt", () => {
    const storage = createMemoryStorage();
    let s = beginDay(freshState(UUID, START), "2026-01-01");
    s = recordAnswer(s, 1, { tier: "slop", display: "a", points: 5 });
    s = recordAnswer(s, 2, { timedOut: true });
    saveState(storage, s);
    const r = loadState(storage, opts).state;
    expect(r.today?.currentPosition).toBe(3);
    expect(r.today?.results[1]).toEqual({ timedOut: true });
    expect(resolveActiveDay(r, Date.parse("2026-01-01T20:00:00Z"))).toBe(
      "2026-01-01",
    );
  });

  it("backs up corrupt JSON and starts fresh", () => {
    const storage = createMemoryStorage({ [PLAYER_STATE_KEY]: "{nope" });
    const r = loadState(storage, opts);
    expect(r.notice).toBe("corrupt-reset");
    expect(storage.getItem(CORRUPT_KEY)).toBe("{nope");
    expect(r.state.history).toEqual([]);
    expect(loadState(storage, opts).notice).toBe("none");
  });

  it("backs up a state that fails the strict schema", () => {
    const bad = JSON.stringify({ ...simulate(1), extra: true });
    const storage = createMemoryStorage({ [PLAYER_STATE_KEY]: bad });
    expect(loadState(storage, opts).notice).toBe("corrupt-reset");
    expect(storage.getItem(CORRUPT_KEY)).toBe(bad);
  });

  it("backs up a newer version to its own slot and keeps it readable", () => {
    const newer = JSON.stringify({ ...simulate(1), version: 2 });
    const storage = createMemoryStorage({ [PLAYER_STATE_KEY]: newer });
    const r = loadState(storage, opts);
    expect(r.notice).toBe("corrupt-reset");
    expect(storage.getItem(newerVersionKey(2))).toBe(newer);
    expect(storage.getItem(CORRUPT_KEY)).toBeNull();
    // Replaced by a fresh state, which now loads normally.
    expect(loadState(storage, opts).notice).toBe("none");
    expect(storage.getItem(newerVersionKey(2))).toBe(newer);
  });

  it("does not let another version or a corrupt load overwrite a slot", () => {
    const v2 = JSON.stringify({ ...simulate(1), version: 2 });
    const v3 = JSON.stringify({ ...simulate(2), version: 3 });
    const storage = createMemoryStorage({ [PLAYER_STATE_KEY]: v2 });
    loadState(storage, opts);
    storage.setItem(PLAYER_STATE_KEY, v3);
    loadState(storage, opts);
    storage.setItem(PLAYER_STATE_KEY, "{nope");
    loadState(storage, opts);
    expect(storage.getItem(newerVersionKey(2))).toBe(v2);
    expect(storage.getItem(newerVersionKey(3))).toBe(v3);
    expect(storage.getItem(CORRUPT_KEY)).toBe("{nope");
  });

  it("keeps the stored data when a newer-version backup cannot be written", () => {
    const newer = JSON.stringify({ ...simulate(1), version: 2 });
    const mem = createMemoryStorage({ [PLAYER_STATE_KEY]: newer });
    const noBackup = {
      getItem: (k: string) => mem.getItem(k),
      setItem: () => {
        throw new Error("quota");
      },
      removeItem: (k: string) => mem.removeItem(k),
    };
    expect(loadState(noBackup, opts).notice).toBe("corrupt-unsaved");
    expect(mem.getItem(PLAYER_STATE_KEY)).toBe(newer);
  });

  it("treats a non-integer or older-than-1 version as plain corrupt", () => {
    const bad = JSON.stringify({ ...simulate(1), version: 2.5 });
    const storage = createMemoryStorage({ [PLAYER_STATE_KEY]: bad });
    expect(loadState(storage, opts).notice).toBe("corrupt-reset");
    expect(storage.getItem(CORRUPT_KEY)).toBe(bad);
  });

  it("treats a base that does not decode as corrupt", () => {
    const s = simulate(3);
    const bad = JSON.stringify({
      ...s,
      base: { ...s.cache, edgeWeightsQ: "AAAA" },
    });
    const storage = createMemoryStorage({ [PLAYER_STATE_KEY]: bad });
    expect(loadState(storage, opts).notice).toBe("corrupt-reset");
  });

  it("resets when the cache fails the contract schema", () => {
    const s = simulate(3);
    const bad = JSON.stringify({ ...s, cache: { ...s.cache, loss: -1 } });
    const storage = createMemoryStorage({ [PLAYER_STATE_KEY]: bad });
    expect(loadState(storage, opts).notice).toBe("corrupt-reset");
  });

  it("rebuilds a cache that passes the schema but does not decode, without resetting", () => {
    const s = simulate(3);
    for (const cache of [{ ...s.cache, edgeWeightsQ: "AAAA" }, undefined]) {
      const bad = JSON.stringify({ ...s, cache });
      const storage = createMemoryStorage({ [PLAYER_STATE_KEY]: bad });
      const r = loadState(storage, opts);
      expect(r.notice).toBe("cache-rebuilt");
      expect(r.state.history).toEqual(s.history);
      expect(r.state.cache).toEqual(s.cache);
      expect(storage.getItem(CORRUPT_KEY)).toBeNull();
    }
  });

  it("keeps the stored data when the corrupt backup cannot be written", () => {
    const mem = createMemoryStorage({ [PLAYER_STATE_KEY]: "{nope" });
    const noBackup = {
      getItem: (k: string) => mem.getItem(k),
      setItem: () => {
        throw new Error("quota");
      },
      removeItem: (k: string) => mem.removeItem(k),
    };
    const r = loadState(noBackup, opts);
    expect(r.notice).toBe("corrupt-unsaved");
    expect(mem.getItem(PLAYER_STATE_KEY)).toBe("{nope");
  });

  it("reports a refused write", () => {
    const refusing = {
      getItem: () => null,
      setItem: () => {
        throw new Error("quota");
      },
      removeItem: () => {},
    };
    expect(saveState(refusing, simulate(1))).toBe(false);
  });
});

describe("stored size", () => {
  it(
    "measures the state after 400 simulated days",
    () => {
      const s = simulate(400);
      const bytes = JSON.stringify(s).length;
      // Measured in P1-03: 61,574 bytes (estimate of stored size, characters) with 365
      // history days plus base and cache. Over the 20 KB target; see the task report.
      console.info(`HEBBEL-SIZE 400 days: ${bytes} bytes`);
      expect(s.history).toHaveLength(365);
      expect(bytes).toBeLessThan(100_000);
    },
    SLOW,
  );
});

describe("stored sound setting", () => {
  // Migration note (D-048 Q2): there is no migration step for sound. An
  // existing saved state keeps its saved value, whatever it is; only a state
  // created new (no stored value) gets the new default of `true`.
  it("keeps a stored value of true", () => {
    const s = freshState(UUID, START);
    const on = { ...s, settings: { ...s.settings, sound: true } };
    const storage = createMemoryStorage();
    saveState(storage, on);
    expect(loadState(storage, opts).state.settings.sound).toBe(true);
  });

  it("keeps a stored value of false", () => {
    const s = freshState(UUID, START);
    const off = { ...s, settings: { ...s.settings, sound: false } };
    const storage = createMemoryStorage();
    saveState(storage, off);
    expect(loadState(storage, opts).state.settings.sound).toBe(false);
  });

  it("starts a corrupt-reset player with sound on", () => {
    const storage = createMemoryStorage({ [PLAYER_STATE_KEY]: "{nope" });
    const r = loadState(storage, opts);
    expect(r.notice).toBe("corrupt-reset");
    expect(r.state.settings.sound).toBe(true);
  });

  it("rejects a stored state without settings as corrupt, so nothing changes there", () => {
    const s = simulate(1);
    const bare = JSON.stringify({ ...s, settings: undefined });
    const storage = createMemoryStorage({ [PLAYER_STATE_KEY]: bare });
    const r = loadState(storage, opts);
    expect(r.notice).toBe("corrupt-reset");
    expect(storage.getItem(CORRUPT_KEY)).toBe(bare);
    // The reset still gives the new player the current defaults.
    expect(r.state.settings.sound).toBe(true);
  });
});
