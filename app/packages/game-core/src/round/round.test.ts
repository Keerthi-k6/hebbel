import type { RoundInProgress } from "@hebbel/contracts";
import { describe, expect, it } from "vitest";
import { Round, type RoundResult } from "./round";

const rarity = { estimated: true, sharePct: 2, top: [] };
const scored = (tier = "fine", points = 45) => ({
  kind: "scored",
  tier,
  points,
  weight: 0.45,
  lossFactor: 0.82,
  display: "Rust",
  rarity,
  scoredBy: "exact",
  contentVersion: "v1",
});
const noSignal = (attemptsLeft: number) => ({
  kind: "no_signal",
  attemptsLeft,
  reason: "unrecognised",
});

function make(extra: Partial<ConstructorParameters<typeof Round>[0]> = {}) {
  const clock = { now: 0 };
  const saved: [number, RoundResult][] = [];
  const round = new Round({
    clock: () => clock.now,
    onResult: (p, r) => saved.push([p, r]),
    ...extra,
  });
  return { round, clock, saved };
}

describe("round", () => {
  it("plays a scored prompt and pauses the timer while animating and on the card", () => {
    const { round, clock, saved } = make();
    round.start();
    clock.now += 4000;
    expect(round.submit()).toBe(1);
    expect(round.timerRunning).toBe(false);
    round.applyResponse(scored());
    expect(round.state).toBe("animating");
    clock.now += 60_000;
    round.animationDone();
    clock.now += 60_000;
    expect(round.state).toBe("card");
    expect(round.timerRunning).toBe(false);
    expect(round.remainingMs()).toBe(21_000);
    round.continue();
    expect(round.position).toBe(2);
    expect(round.remainingMs()).toBe(25_000);
    expect(saved).toEqual([[1, { tier: "fine", display: "Rust", points: 45 }]]);
  });

  it("times out at 25 seconds and stores a timeout", () => {
    const { round, clock, saved } = make();
    round.start();
    clock.now += 24_999;
    expect(round.tick()).toBe(false);
    clock.now += 1;
    expect(round.tick()).toBe(true);
    expect(round.state).toBe("animating");
    expect(saved).toEqual([[1, { timedOut: true }]]);
    expect(round.tick()).toBe(false);
  });

  it("keeps the timer running through no-signal and allows 3 attempts", () => {
    const { round, clock } = make();
    round.start();
    expect(round.submit()).toBe(1);
    round.applyResponse(noSignal(2));
    expect(round.timerRunning).toBe(true);
    clock.now += 1000;
    round.retry();
    expect(round.submit()).toBe(2);
    round.applyResponse(noSignal(1));
    round.retry();
    expect(round.submit()).toBe(3);
    round.applyResponse(noSignal(0));
    expect(round.state).toBe("no-signal");
    expect(() => round.retry()).toThrow();
    clock.now += 25_000;
    expect(round.tick()).toBe(true);
    expect(round.results[0]).toEqual({ timedOut: true });
  });

  it("restores the stored result on locked", () => {
    const { round, saved } = make();
    round.start();
    round.submit();
    round.applyResponse({ kind: "locked", previous: scored("frontier", 100) });
    expect(round.state).toBe("animating");
    expect(saved[0]?.[1]).toEqual({
      tier: "frontier",
      display: "Rust",
      points: 100,
    });
  });

  it("rejects a malformed or mistimed response", () => {
    const { round } = make();
    round.start();
    expect(() => round.applyResponse(scored())).toThrow();
    round.submit();
    expect(() => round.applyResponse({ kind: "scored" })).toThrow();
    expect(round.state).toBe("submitting");
  });

  it("is quiet about illegal calls outside development", () => {
    const { round } = make({ dev: false });
    round.continue();
    expect(round.state).toBe("idle");
    expect(round.submit()).toBeNull();
  });

  it("resumes at the stored prompt with a full timer", () => {
    const results: RoundInProgress["results"] = [
      { tier: "slop", display: "x", points: 5 },
      { timedOut: true },
      null,
      null,
      null,
      null,
      null,
    ];
    const { round, clock } = make({ results, currentPosition: 3 });
    expect(round.state).toBe("idle");
    round.start();
    expect(round.position).toBe(3);
    expect(round.currentPosition).toBe(3);
    clock.now += 1000;
    expect(round.remainingMs()).toBe(24_000);
  });

  it("starts finished when all seven are stored, and rejects bad slot counts", () => {
    const done = Array.from({ length: 7 }, () => ({ timedOut: true as const }));
    expect(make({ results: done, currentPosition: 8 }).round.state).toBe(
      "finished",
    );
    expect(() => make({ results: [null] })).toThrow(RangeError);
  });

  it("plays a full round to finished", () => {
    const { round } = make();
    round.start();
    for (let i = 0; i < 7; i++) {
      round.submit();
      round.applyResponse(scored());
      round.animationDone();
      round.continue();
    }
    expect(round.state).toBe("epoch-end");
    round.epochDone();
    expect(round.state).toBe("finished");
    expect(round.currentPosition).toBe(8);
  });
});

describe("void and replay on the round", () => {
  it("voids without recording anything and pauses the timer", () => {
    const { round, clock, saved } = make();
    round.start();
    clock.now += 10_000;
    round.voidPrompt();
    expect(round.state).toBe("voided");
    expect(round.timerRunning).toBe(false);
    expect(round.results[0]).toBeNull();
    expect(round.currentPosition).toBe(1);
    expect(saved).toEqual([]);
    expect(() => round.tick()).not.toThrow();
    expect(round.tick()).toBe(false);
  });

  it("replays at the same position with fresh attempts and a full timer", () => {
    const { round, clock } = make();
    round.start();
    clock.now += 20_000;
    round.submit();
    round.applyResponse(noSignal(2));
    round.voidPrompt();
    round.replay();
    expect(round.state).toBe("prompt");
    expect(round.position).toBe(1);
    expect(round.attemptsLeft).toBe(3);
    expect(round.remainingMs()).toBe(25_000);
    expect(round.timerRunning).toBe(true);
    expect(round.submit()).toBe(1);
  });

  it("voids from submitting and never records a late reply as a result", () => {
    const { round, saved } = make();
    round.start();
    round.submit();
    round.voidPrompt();
    expect(round.state).toBe("voided");
    expect(() => round.applyResponse(scored())).toThrow();
    expect(saved).toEqual([]);
    round.replay();
    expect(round.state).toBe("prompt");
  });

  it("refuses to void or replay outside their states in development", () => {
    const { round } = make();
    expect(() => round.voidPrompt()).toThrow();
    expect(() => round.replay()).toThrow();
    round.start();
    expect(() => round.replay()).toThrow();
  });

  it("is quiet about void and replay outside development", () => {
    const { round } = make({ dev: false });
    round.voidPrompt();
    expect(round.state).toBe("idle");
    round.start();
    round.replay();
    expect(round.state).toBe("prompt");
  });

  it("plays on after a void and replay as if the prompt were fresh", () => {
    const { round, saved } = make();
    round.start();
    round.voidPrompt();
    round.replay();
    round.submit();
    round.applyResponse(scored());
    round.animationDone();
    round.continue();
    expect(round.position).toBe(2);
    expect(saved).toEqual([[1, { tier: "fine", display: "Rust", points: 45 }]]);
  });
});
