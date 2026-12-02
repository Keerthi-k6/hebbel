/**
 * The verdict's auto-advance (UI v2 stage 3, docs/ui-spec-v1.md "Play, verdict"). After a
 * verdict the next round starts by itself after a short beat; a tap skips the wait. Plain
 * functions with an injectable timer, so the tests need no browser and no fake DOM.
 */

/** The beat between a verdict and the next prompt, in seconds (estimate: "about 3 seconds"). */
export const VERDICT_ADVANCE_SECONDS = 3;

/**
 * True when the verdict moves on by itself. Reduced motion (the system setting or the
 * in-game Reduce effects switch) means tap only, and the last round never auto-advances:
 * it waits on "See result".
 */
export function autoAdvances(opts: {
  reduceEffects: boolean;
  last: boolean;
}): boolean {
  return !opts.reduceEffects && !opts.last;
}

/** The hint under the verdict while the countdown runs. Plain text, not a live region. */
export const advanceHint = (seconds: number): string =>
  `Next round in ${seconds}`;

export interface AdvanceDeps {
  /** False: no countdown, the wait is tap only. */
  auto: boolean;
  seconds?: number;
  /** Runs `fn` after `ms`; returns the cancel function. Defaults to setTimeout. */
  schedule?: (fn: () => void, ms: number) => () => void;
  /** Seconds left, once per second; null when there is no countdown. */
  onTick: (secondsLeft: number | null) => void;
  /** Called at most once: when the countdown ends or the player skips. */
  onAdvance: () => void;
}

export interface Advance {
  /** A tap or the Next button: cancels the wait and advances now. */
  skip(): void;
  /**
   * The player went elsewhere (the menu, the controls, another tab): the countdown stops and
   * the hint goes, so the next round never starts under a dialog. A skip still works, once.
   */
  hold(): void;
  /** Stops the countdown without advancing (the verdict is gone). */
  cancel(): void;
}

const defaultSchedule = (fn: () => void, ms: number): (() => void) => {
  const id = setTimeout(fn, ms);
  return () => clearTimeout(id);
};

/** Starts the wait. The advance fires once however many skips and ticks race. */
export function startAdvance(deps: AdvanceDeps): Advance {
  const schedule = deps.schedule ?? defaultSchedule;
  let done = false;
  let cancelTimer: (() => void) | null = null;
  const stop = () => {
    cancelTimer?.();
    cancelTimer = null;
  };
  const fire = () => {
    if (done) return;
    done = true;
    stop();
    deps.onAdvance();
  };
  const step = (left: number) => {
    deps.onTick(left);
    cancelTimer = schedule(() => {
      cancelTimer = null;
      if (done) return;
      if (left <= 1) fire();
      else step(left - 1);
    }, 1000);
  };
  const seconds = Math.max(
    1,
    Math.round(deps.seconds ?? VERDICT_ADVANCE_SECONDS),
  );
  if (deps.auto) step(seconds);
  else deps.onTick(null);
  return {
    skip: fire,
    hold: () => {
      if (done || cancelTimer === null) return;
      stop();
      deps.onTick(null);
    },
    cancel: () => {
      done = true;
      stop();
    },
  };
}
