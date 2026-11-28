import { MAX_ANSWER_LENGTH } from "@hebbel/contracts";
import { type CSSProperties, useEffect, useId, useRef } from "react";
import { NO_SIGNAL_MESSAGE } from "./tiers";

export type TimerState = "running" | "low" | "expired";

export const LOW_SECONDS = 5;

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

export interface InputBarProps {
  value: string;
  onChange: (value: string) => void;
  onSubmit: () => void;
  secondsLeft: number;
  totalSeconds: number;
  /** Show "no signal. try again" and shake the field. Change shakeKey to shake again. */
  noSignal?: boolean;
  shakeKey?: number;
  /** Disable while the answer is being scored. */
  busy?: boolean;
}

export function InputBar({
  value,
  onChange,
  onSubmit,
  secondsLeft,
  totalSeconds,
  noSignal = false,
  shakeKey = 0,
  busy = false,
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
      onSubmit={(e) => {
        e.preventDefault();
        if (!expired && !busy && value.trim().length > 0) onSubmit();
      }}
    >
      <div className="hb-msg" id={msgId} role="status" aria-live="polite">
        {noSignal ? NO_SIGNAL_MESSAGE : ""}
      </div>
      <div className="hb-inputrow">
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
          value={value}
          maxLength={MAX_ANSWER_LENGTH}
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
          enterKeyHint="send"
          disabled={expired || busy}
          aria-invalid={noSignal ? "true" : undefined}
          aria-describedby={msgId}
          onChange={(e) => onChange(e.target.value)}
        />
        <button
          className="hb-send"
          type="submit"
          disabled={expired || busy || value.trim().length === 0}
        >
          Send
        </button>
      </div>
    </form>
  );
}
