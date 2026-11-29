import {
  type AnswerResponse,
  AnswerResponseSchema,
  type RoundInProgress,
} from "@hebbel/contracts";
import {
  DEFAULT_MAX_ATTEMPTS,
  initialMachine,
  type MachineState,
  PROMPTS_PER_ROUND,
  type RoundEvent,
  type RoundStateName,
  transition,
} from "./machine";
import { type Clock, PromptTimer } from "./timer";

export type RoundResult = NonNullable<RoundInProgress["results"][number]>;

export interface RoundOptions {
  clock: Clock;
  /** Results already stored for today (7 slots). */
  results?: RoundInProgress["results"];
  /** Prompt to resume at, 1..8 (8 means finished). Defaults to 1. */
  currentPosition?: number;
  maxAttempts?: number;
  /** Throw on illegal transitions. Default true; the web app turns it off in production. */
  dev?: boolean;
  durationMs?: number;
  /** Called once per prompt when its result is known, so the caller can save. */
  onResult?: (position: number, result: RoundResult) => void;
}

/**
 * One day's round. The timer runs while the player can type (prompt, no-signal).
 * It pauses while submitting, animating, on a card and at the epoch end.
 * A reload starts the unanswered prompt again with a full timer.
 */
export class Round {
  private machine: MachineState;
  private readonly timer: PromptTimer;
  private readonly maxAttempts: number;
  private readonly dev: boolean;
  private readonly onResult?: (position: number, result: RoundResult) => void;
  private readonly slots: RoundInProgress["results"];

  constructor(opts: RoundOptions) {
    this.maxAttempts = opts.maxAttempts ?? DEFAULT_MAX_ATTEMPTS;
    this.dev = opts.dev ?? true;
    this.onResult = opts.onResult;
    this.timer = new PromptTimer(opts.clock, opts.durationMs);
    this.slots = opts.results
      ? [...opts.results]
      : Array.from({ length: PROMPTS_PER_ROUND }, () => null);
    if (this.slots.length !== PROMPTS_PER_ROUND) {
      throw new RangeError(`results must have ${PROMPTS_PER_ROUND} slots`);
    }
    this.machine = initialMachine(opts.currentPosition ?? 1, this.maxAttempts);
  }

  get state(): RoundStateName {
    return this.machine.state;
  }
  get position(): number {
    return this.machine.position;
  }
  get attemptsLeft(): number {
    return this.machine.attemptsLeft;
  }
  get results(): RoundInProgress["results"] {
    return [...this.slots];
  }
  /** Position to resume at: the next unanswered prompt, 8 when all seven are in. */
  get currentPosition(): number {
    const open = this.slots.indexOf(null);
    return open === -1 ? PROMPTS_PER_ROUND + 1 : open + 1;
  }
  remainingMs(): number {
    return this.timer.remainingMs();
  }
  get timerRunning(): boolean {
    return this.timer.running;
  }

  private send(event: RoundEvent): boolean {
    const before = this.machine;
    this.machine = transition(before, event, {
      maxAttempts: this.maxAttempts,
      dev: this.dev,
    });
    if (this.machine === before) return false;
    this.syncTimer(before.state);
    return true;
  }

  private syncTimer(from: RoundStateName): void {
    const to = this.machine.state;
    const canType = to === "prompt" || to === "no-signal";
    if (
      to === "prompt" &&
      (from === "idle" || from === "card" || from === "voided")
    ) {
      // A replayed prompt starts over, like a reload does: full timer.
      this.timer.start();
    } else if (canType) {
      this.timer.resume();
    } else {
      this.timer.pause();
    }
  }

  private record(result: RoundResult): void {
    const position = this.machine.position;
    this.slots[position - 1] = result;
    this.onResult?.(position, result);
  }

  start(): void {
    this.send({ type: "START" });
  }

  /** Sends the answer. Returns the attempt number (1..3) for the request, or null if ignored. */
  submit(): 1 | 2 | 3 | null {
    const attempt = this.maxAttempts - this.machine.attemptsLeft + 1;
    if (!this.send({ type: "SUBMIT" })) return null;
    return attempt as 1 | 2 | 3;
  }

  /** Feeds in the server's reply. Throws a ZodError if the reply is not an AnswerResponse. */
  applyResponse(raw: unknown): AnswerResponse {
    const response = AnswerResponseSchema.parse(raw);
    if (this.machine.state !== "submitting") {
      // Same rule as any other event: illegal in dev, ignored otherwise.
      this.send({ type: "SCORED" });
      return response;
    }
    if (response.kind === "no_signal") {
      this.send({ type: "NO_SIGNAL", attemptsLeft: response.attemptsLeft });
      return response;
    }
    // "locked" restores the stored result instead of scoring again.
    const scored = response.kind === "locked" ? response.previous : response;
    this.record({
      tier: scored.tier,
      display: scored.display,
      points: scored.points,
    });
    this.send({ type: response.kind === "locked" ? "LOCKED" : "SCORED" });
    return response;
  }

  retry(): void {
    this.send({ type: "RETRY" });
  }

  /**
   * Voids the prompt on screen (judge outage, D-048 Q4). Nothing is recorded:
   * the slot stays empty, the position stays, and the timer stops. Legal from
   * prompt, submitting and no-signal.
   */
  voidPrompt(): void {
    this.send({ type: "VOID" });
  }

  /** Puts a voided prompt back on screen at the same position, with fresh attempts and a full timer. */
  replay(): void {
    this.send({ type: "REPLAY" });
  }

  /** Polls the timer. Returns true if it ran out and the prompt was marked timed out. */
  tick(): boolean {
    const s = this.machine.state;
    if (s !== "prompt" && s !== "no-signal") return false;
    if (!this.timer.expired()) return false;
    this.record({ timedOut: true });
    this.send({ type: "TIMEOUT" });
    return true;
  }

  animationDone(): void {
    this.send({ type: "ANIMATION_DONE" });
  }

  continue(): void {
    this.send({ type: "CONTINUE" });
  }

  epochDone(): void {
    this.send({ type: "EPOCH_DONE" });
  }
}
