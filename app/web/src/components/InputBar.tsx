import { MAX_ANSWER_LENGTH } from "@hebbel/contracts";
import { type CSSProperties, useEffect, useId, useRef } from "react";
import { NO_SIGNAL_MESSAGE } from "./tiers";

export type TimerState = "running" | "low" | "expired";

export const LOW_SECONDS = 5;

/** Shown in the status line while the answer is being scored (the brief's sending state). */
export const CHECKING_MESSAGE = "Checking answer…";

export function timerState(secondsLeft: number): TimerState {
  if (!(secondsLeft > 0)) return "expired";
  return secondsLeft <= LOW_SECONDS ? "low" : "running";
}

/** Fraction of time left, clamped to 0..1. Bad input gives 0. */
export function timerFraction(
  secondsLeft: number,
  totalSeconds: number,
): number {
  if (!(totalSeconds > 0) || !Number.isFinite(secondsLeft)) return 0;
  return Math.min(1, Math.max(0, secondsLeft / totalSeconds));
}

/** Cuts text to the answer limit. Paste and IME input can go past maxLength. */
export function clampAnswer(text: string): string {
  return text.length > MAX_ANSWER_LENGTH
    ? text.slice(0, MAX_ANSWER_LENGTH)
    : text;
}

/** True when Send and Enter may submit: not expired, not busy, and some text. */
export function canSubmit(
  value: string,
  secondsLeft: number,
  busy: boolean,
): boolean {
  return (
    !busy && timerState(secondsLeft) !== "expired" && value.trim().length > 0
  );
}

/**
 * Keeps the answer field focused when a dock button is pressed (P2-70). Pressing a button
 * moves focus to it, which blurs the field: a phone closes the keyboard, the viewport grows
 * and the dock slides away under the thumb, so the browser drops the tap. Cancelling the
 * press stops the focus move; the click still fires, and Enter/Space on a focused button
 * never goes through here. It is wired to pointerdown and to mousedown, because engines
 * differ on which of the two carries the focus change.
 */
export function keepFieldFocus(e: { preventDefault(): void }): void {
  e.preventDefault();
}

/** What the form's submit runs: submits when allowed, then keeps the cursor in a live field. */
export function submitAndRefocus(
  e: { preventDefault(): void },
  canSend: boolean,
  send: () => void,
  field: { disabled: boolean; focus(): void } | null,
): void {
  e.preventDefault();
  if (canSend) send();
  // A disabled (expired) field is left alone: there the keyboard may go.
  if (field && !field.disabled) field.focus();
}

export interface InputBarProps {
  value: string;
  onChange: (value: string) => void;
  onSubmit: () => void;
  secondsLeft: number;
  totalSeconds: number;
  /** Show the no-signal line and shake the field. Change shakeKey to shake again. */
  noSignal?: boolean;
  /**
   * The no-signal line to show (D-082 point 3): the brief's miss line for an
   * unrecognised answer, the locked judge line for low confidence. Left out, the
   * locked line stands.
   */
  noSignalMessage?: string;
  shakeKey?: number;
  /**
   * True while the answer is being scored. The field turns read-only (it keeps focus
   * and the keyboard) and Send is inert; neither leaves the layout.
   */
  busy?: boolean;
  /** True while the answer is being scored: the status line says Checking answer…. */
  checking?: boolean;
  /**
   * The server's suggested spelling (contract change 6), shown beside the no-signal
   * line as "Did you mean {suggestion}?". Plain text: it renders as text, never as
   * HTML. Left out, no suggestion line shows and the miss line stands alone.
   */
  suggestion?: string;
  /** Sends the suggestion as a normal answer (the brief's "Send {suggestion}"). */
  onSendSuggestion?: (suggestion: string) => void;
  /** Dismisses the line ("Keep editing"); the field keeps the player's text. */
  onKeepEditing?: () => void;
}

export function InputBar({
  value,
  onChange,
  onSubmit,
  secondsLeft,
  totalSeconds,
  noSignal = false,
  noSignalMessage,
  shakeKey = 0,
  busy = false,
  checking = false,
  suggestion,
  onSendSuggestion,
  onKeepEditing,
}: InputBarProps) {
  const inputId = useId();
  const msgId = useId();
  const fieldRef = useRef<HTMLInputElement>(null);
  const state = timerState(secondsLeft);
  const expired = state === "expired";
  const shown = Math.max(
    0,
    Math.ceil(Number.isFinite(secondsLeft) ? secondsLeft : 0),
  );
  useEffect(() => {
    const el = fieldRef.current;
    if (!el || !noSignal || shakeKey === 0) return;
    el.classList.remove("hb-shake");
    void el.offsetWidth; // restart the animation
    el.classList.add("hb-shake");
  }, [shakeKey, noSignal]);
  const timerStyle = {
    "--p": timerFraction(secondsLeft, totalSeconds),
  } as CSSProperties;
  return (
    <form
      className="hb-inputbar"
      onSubmit={(e) =>
        submitAndRefocus(
          e,
          canSubmit(value, secondsLeft, busy),
          onSubmit,
          fieldRef.current,
        )
      }
    >
      <div className="hb-msg" id={msgId} role="status" aria-live="polite">
        {noSignal
          ? (noSignalMessage ?? NO_SIGNAL_MESSAGE)
          : checking
            ? CHECKING_MESSAGE
            : ""}
      </div>
      <div className="hb-inputrow hb-glass">
        <div
          className="hb-timer"
          data-state={state}
          style={timerStyle}
          role="timer"
          aria-label={expired ? "Time is up" : `${shown} seconds left`}
        >
          <span aria-hidden="true">{shown}</span>
        </div>
        <label className="hb-visually-hidden" htmlFor={inputId}>
          Your answer
        </label>
        <input
          ref={fieldRef}
          id={inputId}
          className="hb-field"
          type="text"
          inputMode="text"
          value={value}
          maxLength={MAX_ANSWER_LENGTH}
          placeholder="Type one answer…"
          autoComplete="off"
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          enterKeyHint="send"
          // While the answer is scored the field is read-only, not disabled (P2-66):
          // disabling a focused input blurs it and a phone closes the keyboard, which
          // resizes the viewport and moves Send under the player's thumb. Only an expired
          // timer disables it, because then the keyboard may go.
          disabled={expired}
          readOnly={busy}
          aria-busy={busy ? "true" : undefined}
          aria-invalid={noSignal ? "true" : undefined}
          aria-describedby={msgId}
          onChange={(e) => onChange(clampAnswer(e.target.value))}
        />
        <button
          className="hb-send"
          type="submit"
          onPointerDown={keepFieldFocus}
          onMouseDown={keepFieldFocus}
          disabled={!canSubmit(value, secondsLeft, busy)}
        >
          Send
        </button>
      </div>
      {noSignal &&
      suggestion !== undefined &&
      onSendSuggestion &&
      onKeepEditing ? (
        <div className="hb-suggest hb-glass">
          {/* The suggestion is server text: React renders it as text, never as HTML. */}
          <p className="hb-suggestline" role="status">
            Did you mean {suggestion}?
          </p>
          <button
            type="button"
            className="hb-btn hb-k-secondary"
            onPointerDown={keepFieldFocus}
            onMouseDown={keepFieldFocus}
            onClick={() => onSendSuggestion(suggestion)}
          >
            Send {suggestion}
          </button>
          <button
            type="button"
            className="hb-btn hb-k-secondary"
            onPointerDown={keepFieldFocus}
            onMouseDown={keepFieldFocus}
            onClick={onKeepEditing}
          >
            Keep editing
          </button>
        </div>
      ) : null}
    </form>
  );
}
