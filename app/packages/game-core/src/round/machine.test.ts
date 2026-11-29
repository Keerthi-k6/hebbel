import { describe, expect, it } from "vitest";
import {
  IllegalTransitionError,
  initialMachine,
  type MachineOptions,
  type MachineState,
  type RoundEvent,
  transition,
} from "./machine";

const dev: MachineOptions = { maxAttempts: 3, dev: true };
const prod: MachineOptions = { maxAttempts: 3, dev: false };

function run(m: MachineState, ...events: RoundEvent["type"][]): MachineState {
  let s = m;
  for (const type of events) {
    const e: RoundEvent =
      type === "NO_SIGNAL"
        ? { type, attemptsLeft: 2 }
        : ({ type } as RoundEvent);
    s = transition(s, e, dev);
  }
  return s;
}

describe("round machine", () => {
  it("walks one prompt: prompt, submit, animate, card, next prompt", () => {
    const s = run(
      initialMachine(),
      "START",
      "SUBMIT",
      "SCORED",
      "ANIMATION_DONE",
      "CONTINUE",
    );
    expect(s.state).toBe("prompt");
    expect(s.position).toBe(2);
    expect(s.attemptsLeft).toBe(3);
  });

  it("goes card, epoch-end, finished after the seventh prompt", () => {
    const m = { ...initialMachine(7), state: "card" as const };
    const s = run(m, "CONTINUE", "EPOCH_DONE");
    expect(s.state).toBe("finished");
  });

  it("allows a timeout from prompt and from no-signal", () => {
    expect(run(initialMachine(), "START", "TIMEOUT").state).toBe("animating");
    const s = run(initialMachine(), "START", "SUBMIT", "NO_SIGNAL", "TIMEOUT");
    expect(s.state).toBe("animating");
  });

  it("limits retries to the attempts left", () => {
    let s = run(initialMachine(), "START");
    for (let i = 0; i < 3; i++) {
      s = run(s, "SUBMIT");
      s = transition(s, { type: "NO_SIGNAL", attemptsLeft: 2 }, dev);
      if (i < 2) s = run(s, "RETRY");
    }
    expect(s.state).toBe("no-signal");
    expect(s.attemptsLeft).toBe(0);
    expect(() => run(s, "RETRY")).toThrow(IllegalTransitionError);
    expect(run(s, "TIMEOUT").state).toBe("animating");
  });

  it("uses the server's lower attemptsLeft", () => {
    const s = run(initialMachine(), "START", "SUBMIT");
    const n = transition(s, { type: "NO_SIGNAL", attemptsLeft: 0 }, dev);
    expect(n.attemptsLeft).toBe(0);
  });

  it("throws on an illegal event in development", () => {
    expect(() => run(initialMachine(), "SUBMIT")).toThrow(
      IllegalTransitionError,
    );
    expect(() => run(initialMachine(), "START", "CONTINUE")).toThrow(
      /CONTINUE in prompt/,
    );
  });

  it("ignores an illegal event outside development", () => {
    const m = initialMachine();
    expect(transition(m, { type: "SUBMIT" }, prod)).toBe(m);
  });

  it("starts finished when resumed past the last prompt", () => {
    expect(initialMachine(8).state).toBe("finished");
    expect(() => initialMachine(0)).toThrow(RangeError);
  });
});
