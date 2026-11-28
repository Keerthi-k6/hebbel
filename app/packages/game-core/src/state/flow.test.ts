import { describe, expect, it } from "vitest";
import { Round } from "../round";
import { beginDay, freshState, recordAnswer } from "./player";
import { createMemoryStorage } from "./storage";
import { loadState, saveState } from "./store";
import { START, UUID } from "./testing";

const scored = (tier: string, points: number) => ({
  kind: "scored",
  tier,
  points,
  weight: 0.5,
  lossFactor: 0.8,
  display: "Rust",
  rarity: { estimated: true, sharePct: 3, top: [] },
  scoredBy: "exact",
  contentVersion: "v1",
});

describe("round and storage together", () => {
  it("saves after every answer and a reload resumes at the right prompt", () => {
    const storage = createMemoryStorage();
    let state = beginDay(freshState(UUID, START), "2026-01-01");
    const clock = { now: 0 };
    const play = (r: Round) => {
      r.start();
      r.submit();
    };
    const round = new Round({
      clock: () => clock.now,
      onResult: (position, result) => {
        state = recordAnswer(state, position, result);
        expect(saveState(storage, state)).toBe(true);
      },
    });

    // Prompt 1: scored.
    play(round);
    round.applyResponse(scored("fine", 45));
    round.animationDone();
    round.continue();
    // Prompt 2: server says locked, so the stored result comes back.
    round.submit();
    round.applyResponse({ kind: "locked", previous: scored("frontier", 100) });
    round.animationDone();
    round.continue();
    // Prompt 3: the timer runs out.
    clock.now += 25_000;
    expect(round.tick()).toBe(true);

    // Reload.
    const loaded = loadState(storage, {
      nowMs: START,
      newSessionId: () => UUID,
    }).state;
    expect(loaded.today?.currentPosition).toBe(4);
    const resumed = new Round({
      clock: () => clock.now,
      results: loaded.today?.results,
      currentPosition: loaded.today?.currentPosition,
    });
    resumed.start();
    expect(resumed.position).toBe(4);
    expect(resumed.remainingMs()).toBe(25_000);
    expect(resumed.results.slice(0, 3)).toEqual([
      { tier: "fine", display: "Rust", points: 45 },
      { tier: "frontier", display: "Rust", points: 100 },
      { timedOut: true },
    ]);
  });
});
