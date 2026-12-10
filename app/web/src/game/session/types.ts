import type {
  BatchPlan,
  EpochSummary,
  NetworkVisualState,
  PlayerStateV1,
  PublicPrompt,
  RarityReveal,
  TierId,
} from "@hebbel/contracts";
import type { LoadNotice } from "@hebbel/game-core";

export type Settings = PlayerStateV1["settings"];

/** One square of the strip: a tier, a timeout, or not answered yet. */
export type StripItem = TierId | "timeout" | null;

/** Shown when the judge cannot answer. The panel keeps the field editable and offers Retry. */
export const JUDGE_RESTING_MESSAGE = "The judge is resting.";
/** Exact text of a no-signal reply. */
export const NO_SIGNAL_MESSAGE = "no signal. try again";
/** The brief's miss line (D-082 point 3): the answer is not on this round's list. */
export const MISS_MESSAGE =
  "That answer isn't on this round's list. Try another.";

/**
 * The counted no-signal reasons that reach the UI. The judge's own troubles
 * (`judge_unavailable`, `budget_exhausted`) never do: they become a hold instead.
 */
export type NoSignalReason = "unrecognised" | "low_confidence";

/** The line for a counted no-signal reply (D-082 point 3): the brief's miss line when the answer is not on the list, the locked judge line for low confidence. */
export function noSignalMessage(reason: NoSignalReason | undefined): string {
  return reason === "unrecognised" ? MISS_MESSAGE : NO_SIGNAL_MESSAGE;
}

export type InputError = "empty" | "too_long";

/**
 * Why the field is held. The field stays editable in every hold (P1-54); the hold only
 * says what sending may do. `network` keeps the typed text and offers Retry, and the
 * timer keeps running. `judge_resting` is the same, plus "Try a different answer".
 * `rate_limited` waits its seconds; sending is refused until the wait is over.
 */
export type Hold =
  | { kind: "network"; message: string }
  | { kind: "rate_limited"; message: string; retryInMs: number }
  | { kind: "judge_resting"; message: string };

interface Common {
  dayId: string;
  dayNumber: number;
  /** Prompt on screen, 1..7. */
  position: number;
  strip: StripItem[];
  settings: Settings;
  /** False when the last save was refused (private mode, quota). */
  storageOk: boolean;
}

export interface PromptView {
  prompt: PublicPrompt;
  durationMs: number;
  remainingMs: number;
  attemptsLeft: number;
}

export interface CardData {
  tier: TierId;
  display: string | null;
  points: number;
  explanation?: string;
  source?: { url: string; title?: string };
  rarity: RarityReveal;
  /** True when the server returned the earlier result for this prompt. */
  locked: boolean;
}

export interface LoadingSnapshot {
  phase: "loading";
}

export interface ErrorSnapshot {
  phase: "error";
  message: string;
  /** Call `start()` again. */
  canRetry: true;
}

/**
 * The calm empty state (P2-48): the day endpoint answered 404, so no day is
 * published for today. No retry is offered: starting again cannot conjure a day.
 */
export interface EmptySnapshot {
  phase: "empty";
  message: string;
}

/** The empty state's copy (P2-48). The reset is 00:00 UTC, said plainly. */
export const EMPTY_DAY_MESSAGE =
  "No puzzle yet today. A new puzzle appears each day at 00:00 UTC.";

export interface IntroSnapshot extends Common {
  phase: "intro";
  notice: LoadNotice;
  /** True when a round was already under way: the next prompt starts with a full timer. */
  resumed: boolean;
  /**
   * The active day is already complete (D-118): the title shows its "come back
   * tomorrow" state and the recap opens by choice. Left out, the day is playable.
   */
  finished?: { points: number };
  streak: number;
  /** The overview as it stands, drawn with no animation. */
  network: NetworkVisualState;
}

export interface PromptSnapshot extends Common, PromptView {
  phase: "prompt";
  /** Typed text kept after a failed call, for the field to show again. */
  pendingText: string;
  inputError: InputError | null;
  hold: Hold | null;
  /** False while the field is held. */
  canType: boolean;
}

export interface JudgingSnapshot extends Common, PromptView {
  phase: "judging";
}

export interface NoSignalSnapshot extends Common, PromptView {
  phase: "no_signal";
  /**
   * Why the judge gave no signal, from the reply (D-082 point 3): it picks the line,
   * the brief's miss line or the locked judge one. The controller always sets it;
   * test fakes may omit it and render as low confidence.
   */
  reason?: NoSignalReason;
  message: typeof NO_SIGNAL_MESSAGE;
  /**
   * The server's suggested spelling (contract change 6), when the counted reply names
   * one. Plain text, rendered as text only. The controller drops it on every new send,
   * on dismissSuggestion and on any phase change, so a stale one never renders.
   */
  suggestion?: string;
  /** At zero only the timer can end the prompt. */
  canType: boolean;
  inputError: InputError | null;
  hold: Hold | null;
  pendingText: string;
}

/**
 * A scored answer (a dead end is a scored `hall`). `before`, `plan` and `after`
 * are separate: `after` stays null until the renderer reports it is done (or the
 * player skips), so the UI never shows the result early.
 */
export interface ScoredSnapshot extends Common {
  phase: "scored";
  step: "animating" | "card";
  before: NetworkVisualState;
  plan: BatchPlan;
  after: NetworkVisualState | null;
  card: CardData;
  /** True when the player skipped the animation; the renderer should cut to the end. */
  skipped: boolean;
  /** From the `waitForContinue` setting: when false the UI may move on by itself. */
  autoContinue: boolean;
}

export interface TimeoutSnapshot extends Common {
  phase: "timeout";
  /** The overview after the timeout trained as a hallucination. No plan, no tunnel. */
  network: NetworkVisualState;
  /** Rarity and explanation from the server, once the call returns. */
  reveal: { rarity: RarityReveal; explanation?: string } | null;
  /** True when the timeout call failed. Shown quietly; the timeout is still recorded. */
  revealFailed: boolean;
  autoContinue: boolean;
}

/**
 * The prompt was voided (D-048 Q4): the judge was down for the whole timer, so nothing
 * was recorded and nothing trained. A replay puts the same prompt back with a fresh
 * timer and full attempts. A reload lands here too, as a fresh prompt (nothing is stored).
 */
export interface VoidedSnapshot extends Common {
  phase: "voided";
}

export interface EpochEndSnapshot extends Common {
  phase: "epoch_end";
  /** For `playEpochEnd`. */
  summary: EpochSummary;
  /** For the share card. Tiers only, never answers. */
  share: {
    number: number;
    tiers: TierId[];
    timedOut: boolean[];
    points: number;
    streak: number;
    stage: 0 | 1 | 2 | 3 | 4;
  };
  network: NetworkVisualState;
}

/**
 * The finished day's result screen (B-12, UI v2 stage 4): the score, the pixel charge and
 * the seven tiers, between the last verdict and the recap, and between the recap and home.
 * It carries the epoch-end inputs, so the scene celebrates here and the recap never replays
 * it. The last round's card is rebuilt from the stored round, so a typed answer with no
 * display name and the judge's reveal extras are absent.
 */
export interface ResultSnapshot extends Common {
  phase: "result";
  /** For `playEpochEnd`. */
  summary: EpochSummary;
  /** The run's score and tiers, tiers only, never answers. */
  share: EpochEndSnapshot["share"];
  network: NetworkVisualState;
  card:
    | { kind: "scored"; tier: TierId; display: string | null; points: number }
    | { kind: "lost" };
}

export type SessionSnapshot =
  | LoadingSnapshot
  | ErrorSnapshot
  | EmptySnapshot
  | IntroSnapshot
  | PromptSnapshot
  | JudgingSnapshot
  | NoSignalSnapshot
  | ScoredSnapshot
  | TimeoutSnapshot
  | VoidedSnapshot
  | ResultSnapshot
  | EpochEndSnapshot;

export interface SessionController {
  subscribe(listener: () => void): () => void;
  getSnapshot(): SessionSnapshot;
  /** Loads state and today's day. Also the retry from the `error` phase. */
  start(): Promise<void>;
  /**
   * Home is always the Back to title target (D-118): returns to the title screen from
   * the recap without a network call. A finished day keeps its "come back tomorrow"
   * state there; an unfinished one offers Resume.
   */
  toTitle(): void;
  /**
   * The finished day's last result, on its own (B-12): from the recap's back arrow or
   * the home screen's View result. Rebuilt from the stored round, no network call.
   */
  showResult(): void;
  /** Opens the finished day's recap by choice, from the home or result screen (D-118). */
  showRecap(): void;
  /** Sends the answer. Trims and checks 1 to 60 characters first. */
  submit(text: string): Promise<void>;
  /** Sends the held text again after a network error or the judge resting. */
  retry(): Promise<void>;
  /**
   * Dismisses the suggested answer (the brief's "Keep editing", contract change 6):
   * the line goes and the field keeps the player's text.
   */
  dismissSuggestion(): void;
  /** From the voided panel: the same prompt again, with a fresh timer and full attempts. */
  replay(): void;
  /** From the intro and from a card: on to the next prompt or the epoch end. */
  continue(): void;
  /** The renderer finished the batch: show the card. */
  animationDone(): void;
  /** The player skipped the animation. */
  skipAnimation(): void;
  setSettings(patch: Partial<Settings>): void;
  /** Polls the timer. The controller also calls it on its own ticker. */
  tick(): void;
  dispose(): void;
}
