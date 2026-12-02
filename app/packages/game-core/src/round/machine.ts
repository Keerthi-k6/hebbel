/** Round state machine. Pure: no timers, no renderer, no network. */

export const ROUND_STATES = [
  "idle",
  "prompt",
  "submitting",
  "no-signal",
  "voided",
  "animating",
  "card",
  "epoch-end",
  "finished",
] as const;
export type RoundStateName = (typeof ROUND_STATES)[number];

export type RoundEvent =
  | { type: "START" }
  | { type: "SUBMIT" }
  | { type: "NO_SIGNAL"; attemptsLeft: number }
  | { type: "RETRY" }
  | { type: "SCORED" }
  | { type: "LOCKED" }
  | { type: "TIMEOUT" }
  | { type: "VOID" }
  | { type: "REPLAY" }
  | { type: "ANIMATION_DONE" }
  | { type: "CONTINUE" }
  | { type: "EPOCH_DONE" };

export const PROMPTS_PER_ROUND = 7;

export interface MachineState {
  state: RoundStateName;
  /** Prompt on screen, 1..7. */
  position: number;
  /** Submissions left for this prompt before only the timeout can end it. */
  attemptsLeft: number;
}

export class IllegalTransitionError extends Error {
  constructor(from: RoundStateName, event: RoundEvent["type"]) {
    super(`illegal round transition: ${event} in ${from}`);
    this.name = "IllegalTransitionError";
  }
}

export interface MachineOptions {
  /** Retries allowed per prompt (config NO_SIGNAL_ATTEMPTS, 1..3). */
  maxAttempts: number;
  /** Throw on illegal transitions (development). When false they are ignored. */
  dev: boolean;
}

export const DEFAULT_MAX_ATTEMPTS = 3;

export function initialMachine(
  position = 1,
  maxAttempts = DEFAULT_MAX_ATTEMPTS,
): MachineState {
  if (!Number.isInteger(position) || position < 1) {
    throw new RangeError("position must be a positive integer");
  }
  if (position > PROMPTS_PER_ROUND) {
    return { state: "finished", position: PROMPTS_PER_ROUND, attemptsLeft: 0 };
  }
  return { state: "idle", position, attemptsLeft: maxAttempts };
}

function next(
  m: MachineState,
  event: RoundEvent,
  opts: MachineOptions,
): MachineState | null {
  switch (m.state) {
    case "idle":
      if (event.type === "START") {
        return { ...m, state: "prompt", attemptsLeft: opts.maxAttempts };
      }
      return null;
    case "prompt":
      if (event.type === "SUBMIT") {
        return m.attemptsLeft > 0
          ? { ...m, state: "submitting", attemptsLeft: m.attemptsLeft - 1 }
          : null;
      }
      if (event.type === "TIMEOUT") return { ...m, state: "animating" };
      if (event.type === "VOID") {
        // Judge outage: the prompt is voided, not timed out. Nothing is recorded;
        // the position stays so a reload resumes the same prompt.
        return { ...m, state: "voided", attemptsLeft: opts.maxAttempts };
      }
      return null;
    case "submitting":
      if (event.type === "SCORED" || event.type === "LOCKED") {
        return { ...m, state: "animating" };
      }
      if (event.type === "VOID") {
        return { ...m, state: "voided", attemptsLeft: opts.maxAttempts };
      }
      if (event.type === "NO_SIGNAL") {
        // Trust the lower of the server's count and ours.
        const left = Math.max(0, Math.min(event.attemptsLeft, m.attemptsLeft));
        return { ...m, state: "no-signal", attemptsLeft: left };
      }
      return null;
    case "no-signal":
      if (event.type === "RETRY") {
        return m.attemptsLeft > 0 ? { ...m, state: "prompt" } : null;
      }
      if (event.type === "TIMEOUT") return { ...m, state: "animating" };
      if (event.type === "VOID") {
        return { ...m, state: "voided", attemptsLeft: opts.maxAttempts };
      }
      return null;
    case "voided":
      // Only a replay leaves this state, and it lands back on the same prompt.
      if (event.type === "REPLAY") {
        return { ...m, state: "prompt", attemptsLeft: opts.maxAttempts };
      }
      return null;
    case "animating":
      return event.type === "ANIMATION_DONE" ? { ...m, state: "card" } : null;
    case "card":
      if (event.type !== "CONTINUE") return null;
      return m.position < PROMPTS_PER_ROUND
        ? {
            state: "prompt",
            position: m.position + 1,
            attemptsLeft: opts.maxAttempts,
          }
        : { ...m, state: "epoch-end" };
    case "epoch-end":
      return event.type === "EPOCH_DONE" ? { ...m, state: "finished" } : null;
    case "finished":
      return null;
  }
}

/** Applies an event. Illegal events throw when `dev` is on, otherwise they change nothing. */
export function transition(
  m: MachineState,
  event: RoundEvent,
  opts: MachineOptions,
): MachineState {
  const to = next(m, event, opts);
  if (to) return to;
  if (opts.dev) throw new IllegalTransitionError(m.state, event.type);
  return m;
}
