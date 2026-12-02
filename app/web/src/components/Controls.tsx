import { useState } from "react";
import {
  type CameraSetting,
  type CameraStorage,
  readCameraSetting,
  writeCameraSetting,
} from "../play/camera-setting";

export interface ControlsProps {
  onReplay: () => void;
  onSkip: () => void;
  fast: boolean;
  onFastChange: (on: boolean) => void;
  reduceEffects: boolean;
  onReduceEffectsChange: (on: boolean) => void;
  waitForContinue: boolean;
  onWaitForContinueChange: (on: boolean) => void;
  /** Disable skip when nothing is animating. */
  canSkip?: boolean;
  /** Start with the drawer open (previews and tests). Closed by default. */
  open?: boolean;
  /** Sound on/off. The drawer switch and the summary-row speaker button show the same state. */
  sound?: boolean;
  onSoundChange?: (on: boolean) => void;
  /** The sound style, held by the audio module under its own storage key. */
  soundStyle?: string;
  onSoundStyleChange?: (style: string) => void;
  /**
   * The storage the Camera choice lives in. Defaults to the browser's localStorage. The row
   * wires itself (D-068): the scene listens for changes, so no props flow through the game
   * layer for it. A test passes its own storage to read and assert the writes.
   */
  cameraStorage?: CameraStorage;
}

/** The two fly-throughs, Follow the signal first and default (D-068). */
const CAMERAS = [
  { value: "chase", label: "Follow the signal" },
  { value: "first-person", label: "First person" },
] as const;

/**
 * What the Camera select runs when the player picks one. Exported for the component test:
 * the test environment renders to static markup, so it calls the handler directly.
 */
export function onCameraSelect(
  value: string,
  storage: CameraStorage | undefined,
  set: (camera: CameraSetting) => void,
): void {
  const camera = value === "first-person" ? "first-person" : "chase";
  writeCameraSetting(camera, storage);
  set(camera);
}

/** The three styles the audio engine ships; Kalimba first and default (P1-58). */
const SOUND_STYLES = [
  { value: "kalimba", label: "Kalimba" },
  { value: "glass", label: "Glass" },
  { value: "retro", label: "Retro" },
] as const;

/** A small speaker: waves when sound is on, a cross when it is off. */
export function SpeakerIcon({ on }: { on: boolean }) {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M4 9v6h4l5 4V5L8 9H4z" fill="currentColor" />
      {on ? (
        <path
          d="M16 8.5a5 5 0 0 1 0 7M18.5 6a8.5 8.5 0 0 1 0 12"
          stroke="currentColor"
          strokeWidth="2"
          fill="none"
          strokeLinecap="round"
        />
      ) : (
        <path
          d="M16 9l6 6M22 9l-6 6"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
        />
      )}
    </svg>
  );
}

/**
 * The standalone sound icon (UI v2 stage 2): the same speaker the Controls drawer shows, as
 * one 48 square icon button for the home top bar, where there is no drawer.
 */
export function SoundButton({
  on,
  onChange,
}: {
  on: boolean;
  onChange: (on: boolean) => void;
}) {
  return (
    <button
      type="button"
      className="hb-btn hb-soundbtn hb-k-icon"
      aria-label={on ? "Sound on" : "Sound off"}
      aria-pressed={on}
      title={on ? "Sound on" : "Sound off"}
      onClick={() => onChange(!on)}
    >
      <SpeakerIcon on={on} />
    </button>
  );
}

/** The brief's Reduce effects explanation, pinned under the switch (P1-77). */
export const REDUCE_EFFECTS_NOTE =
  "See the result with less movement. Your score stays the same.";

interface OptProps {
  label: string;
  checked: boolean;
  onChange: (on: boolean) => void;
  /** The switch's state shown after the label, e.g. Off or On (the brief's Sound row). */
  state?: string;
  /** A plain-language explanation under the label (the brief's Reduce effects row). */
  note?: string;
}
function Opt({ label, checked, onChange, state, note }: OptProps) {
  return (
    <label className="hb-opt">
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span className="hb-opttext">
        {label}
        {state ? (
          <span className="hb-optstate">
            {" · "}
            {state}
          </span>
        ) : null}
        {note ? <span className="hb-optnote">{note}</span> : null}
      </span>
    </label>
  );
}

export function Controls(p: ControlsProps) {
  const sound =
    p.sound !== undefined ? { on: p.sound, change: p.onSoundChange } : null;
  const style =
    p.soundStyle !== undefined
      ? { value: p.soundStyle, change: p.onSoundStyleChange }
      : null;
  const [camera, setCamera] = useState<CameraSetting>(() =>
    readCameraSetting(p.cameraStorage),
  );
  return (
    <details className="hb-drawer hb-glass" open={p.open}>
      <summary className="hb-drawer-sum">
        Controls
        {sound ? (
          <button
            type="button"
            className="hb-btn hb-soundbtn hb-k-icon"
            aria-label={sound.on ? "Sound on" : "Sound off"}
            aria-pressed={sound.on}
            title={sound.on ? "Sound on" : "Sound off"}
            onClick={(e) => {
              // The speaker button sits in the summary row but must not open the drawer.
              e.preventDefault();
              e.stopPropagation();
              sound.change?.(!sound.on);
            }}
          >
            <SpeakerIcon on={sound.on} />
          </button>
        ) : null}
      </summary>
      <fieldset className="hb-controls">
        <legend className="hb-visually-hidden">Playback controls</legend>
        <button
          type="button"
          className="hb-btn hb-k-secondary"
          onClick={p.onReplay}
        >
          Replay animation
        </button>
        <button
          type="button"
          className="hb-btn hb-k-secondary"
          onClick={p.onSkip}
          disabled={p.canSkip === false}
        >
          Skip animation
        </button>
        {sound ? (
          <Opt
            label="Sound"
            state={sound.on ? "On" : "Off"}
            checked={sound.on}
            onChange={(on) => sound.change?.(on)}
          />
        ) : null}
        {style ? (
          <label className="hb-opt">
            Sound style
            <select
              className="hb-btn hb-k-secondary"
              value={style.value}
              onChange={(e) => style.change?.(e.target.value)}
            >
              {SOUND_STYLES.map((s) => (
                <option key={s.value} value={s.value}>
                  {s.label}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        <label className="hb-opt">
          Camera
          <select
            className="hb-btn hb-k-secondary"
            value={camera}
            onChange={(e) =>
              onCameraSelect(e.target.value, p.cameraStorage, setCamera)
            }
          >
            {CAMERAS.map((c) => (
              <option key={c.value} value={c.value}>
                {c.label}
              </option>
            ))}
          </select>
        </label>
        <Opt label="Fast mode" checked={p.fast} onChange={p.onFastChange} />
        <Opt
          label="Reduce effects"
          note={REDUCE_EFFECTS_NOTE}
          checked={p.reduceEffects}
          onChange={p.onReduceEffectsChange}
        />
        <Opt
          label="Wait for me to tap continue"
          checked={p.waitForContinue}
          onChange={p.onWaitForContinueChange}
        />
      </fieldset>
    </details>
  );
}
