import { describe, expect, it } from "vitest";
import { Round } from "../round";
import { beginDay, freshState, networkFor, recordAnswer } from "./player";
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

describe("voided prompt writes nothing", () => {
  const clock = { now: 0 };

  function newState(): ReturnType<typeof freshState> {
    return beginDay(freshState(UUID, START), "2026-01-01");
  }

  it("a voided and replayed prompt leaves the day record as if nothing happened", () => {
    // Baseline: seven scored answers, no void.
    let base = newState();
    const plain = new Round({
      clock: () => clock.now,
      onResult: (position, result) => {
        base = recordAnswer(base, position, result);
      },
    });
    plain.start();
    for (let p = 1; p <= 7; p++) {
      plain.submit();
      plain.applyResponse(scored("fine", 45));
      plain.animationDone();
      plain.continue();
    }
    plain.epochDone();

    // Same day, but prompt 3 is voided once and replayed.
    let state = newState();
    const withVoid = new Round({
      clock: () => clock.now,
      onResult: (position, result) => {
        state = recordAnswer(state, position, result);
      },
    });
    withVoid.start();
    for (let p = 1; p <= 7; p++) {
      if (p === 3) {
        withVoid.voidPrompt();
        expect(state.today?.results[2]).toBeNull();
        expect(state.today?.currentPosition).toBe(3);
        withVoid.replay();
      }
      withVoid.submit();
      withVoid.applyResponse(scored("fine", 45));
      withVoid.animationDone();
      withVoid.continue();
    }
    withVoid.epochDone();

    expect(state.today?.results).toEqual(base.today?.results);
    expect(state.history).toHaveLength(1);
    const rec = state.history[0];
    const baseRec = base.history[0];
    expect(rec?.timedOut).toEqual([
      false,
      false,
      false,
      false,
      false,
      false,
      false,
    ]);
    expect(rec?.tiers).toEqual(baseRec?.tiers);
    expect(rec?.points).toBe(baseRec?.points);
    expect(rec?.points).toBe(45 * 7);
    expect(state.totals.pointsAllTime).toBe(base.totals.pointsAllTime);
    expect(networkFor(state).loss).toBeCloseTo(networkFor(base).loss, 10);
    expect(state.streak).toEqual(base.streak);
    expect(state.streak.current).toBe(1);
  });

  it("a voided prompt that is never replayed stays unfinished, with no unfair zero", () => {
    let state = newState();
    const round = new Round({
      clock: () => clock.now,
      onResult: (position, result) => {
        state = recordAnswer(state, position, result);
      },
    });
    round.start();
    round.submit();
    round.applyResponse(scored("fine", 45));
    round.animationDone();
    round.continue();
    round.submit();
    round.applyResponse(scored("fine", 45));
    round.animationDone();
    round.continue();
    round.voidPrompt();
    expect(state.today?.currentPosition).toBe(3);
    // The round cannot move on: position 4 is not open, so no result and no
    // record can ever be produced for the voided prompt.
    expect(() => recordAnswer(state, 4, { timedOut: true })).toThrow(
      /expected position 3/,
    );
    expect(state.history).toHaveLength(0);
    expect(round.tick()).toBe(false);
  });

  it("saving and reloading at the void resumes the same prompt with a fresh timer", () => {
    const storage = createMemoryStorage();
    let state = newState();
    const round = new Round({
      clock: () => clock.now,
      onResult: (position, result) => {
        state = recordAnswer(state, position, result);
        expect(saveState(storage, state)).toBe(true);
      },
    });
    round.start();
    round.submit();
    round.applyResponse(scored("fine", 45));
    round.animationDone();
    round.continue();
    round.submit();
    round.applyResponse(scored("fine", 45));
    round.animationDone();
    round.continue();
    clock.now += 20_000;
    round.voidPrompt();
    expect(saveState(storage, state)).toBe(true);

    const loaded = loadState(storage, {
      nowMs: START,
      newSessionId: () => UUID,
    }).state;
    expect(loaded.today?.currentPosition).toBe(3);
    expect(loaded.today?.results[2]).toBeNull();
    const resumed = new Round({
      clock: () => clock.now,
      results: loaded.today?.results,
      currentPosition: loaded.today?.currentPosition,
    });
    resumed.start();
    expect(resumed.position).toBe(3);
    expect(resumed.attemptsLeft).toBe(3);
    expect(resumed.remainingMs()).toBe(25_000);
  });
});
