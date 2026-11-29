import { describe, expect, it } from "vitest";
import {
  IllegalTransitionError,
  initialMachine,
  type MachineOptions,
  type MachineState,
  ROUND_STATES,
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

describe("void and replay", () => {
  it("lists voided among the round states", () => {
    expect(ROUND_STATES).toContain("voided");
  });

  it("voids from prompt, submitting and no-signal, keeping the position and resetting attempts", () => {
    const started = run(initialMachine(), "START");
    expect(run(started, "VOID")).toEqual({
      state: "voided",
      position: 1,
      attemptsLeft: 3,
    });
    const submitting = run(initialMachine(), "START", "SUBMIT");
    expect(run(submitting, "VOID")).toEqual({
      state: "voided",
      position: 1,
      attemptsLeft: 3,
    });
    const noSignal = run(initialMachine(), "START", "SUBMIT", "NO_SIGNAL");
    expect(noSignal.attemptsLeft).toBe(2);
    expect(run(noSignal, "VOID")).toEqual({
      state: "voided",
      position: 1,
      attemptsLeft: 3,
    });
  });

  it("keeps the position when voiding a later prompt", () => {
    const m = run(
      initialMachine(),
      "START",
      "SUBMIT",
      "SCORED",
      "ANIMATION_DONE",
      "CONTINUE",
    );
    expect(m.position).toBe(2);
    expect(run(m, "VOID").position).toBe(2);
  });

  it("replays only from voided, at the same position with the maximum attempts", () => {
    const voided = run(initialMachine(), "START", "VOID");
    const replayed = run(voided, "REPLAY");
    expect(replayed).toEqual({
      state: "prompt",
      position: 1,
      attemptsLeft: 3,
    });
    expect(() => run(replayed, "REPLAY")).toThrow(IllegalTransitionError);
    expect(() => run(initialMachine(), "START", "REPLAY")).toThrow(
      IllegalTransitionError,
    );
  });

  it("throws on VOID and REPLAY everywhere else", () => {
    const states: [MachineState, string][] = [
      [initialMachine(), "idle"],
      [run(initialMachine(), "START", "SUBMIT", "SCORED"), "animating"],
      [
        run(initialMachine(), "START", "SUBMIT", "SCORED", "ANIMATION_DONE"),
        "card",
      ],
      [
        run({ ...initialMachine(7), state: "card" as const }, "CONTINUE"),
        "epoch-end",
      ],
      [
        run(
          { ...initialMachine(7), state: "card" as const },
          "CONTINUE",
          "EPOCH_DONE",
        ),
        "finished",
      ],
    ];
    for (const [m, name] of states) {
      expect(m.state).toBe(name);
      expect(() => run(m, "VOID")).toThrow(IllegalTransitionError);
      expect(() => run(m, "REPLAY")).toThrow(IllegalTransitionError);
    }
  });

  it("ignores VOID and REPLAY everywhere else outside development", () => {
    const m = initialMachine();
    expect(transition(m, { type: "VOID" }, prod)).toBe(m);
    expect(transition(m, { type: "REPLAY" }, prod)).toBe(m);
  });

  it("never leaves voided without a replay", () => {
    const voided = run(initialMachine(), "START", "VOID");
    for (const type of [
      "SUBMIT",
      "NO_SIGNAL",
      "SCORED",
      "LOCKED",
      "TIMEOUT",
      "ANIMATION_DONE",
      "CONTINUE",
      "EPOCH_DONE",
    ] as const) {
      const e: RoundEvent =
        type === "NO_SIGNAL"
          ? { type, attemptsLeft: 2 }
          : ({ type } as RoundEvent);
      expect(() => transition(voided, e, dev)).toThrow(IllegalTransitionError);
    }
  });

  it("keeps the position under any sequence of void and replay", () => {
    // Outside development illegal events are ignored, so any sequence works.
    let s = transition(
      run(
        initialMachine(),
        "START",
        "SUBMIT",
        "SCORED",
        "ANIMATION_DONE",
        "CONTINUE",
      ),
      { type: "VOID" },
      prod,
    );
    expect(s.position).toBe(2);
    const sequence = [
      "VOID",
      "REPLAY",
      "VOID",
      "VOID",
      "REPLAY",
      "REPLAY",
      "VOID",
      "REPLAY",
    ] as const;
    for (const type of sequence) {
      s = transition(s, { type }, prod);
      expect(s.position).toBe(2);
      expect(["prompt", "voided"]).toContain(s.state);
      expect(s.state).not.toBe("animating");
      expect(s.state).not.toBe("finished");
    }
    expect(s.state).toBe("prompt");
  });
});
