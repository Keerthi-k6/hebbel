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
}

/** The three styles the audio engine ships; Kalimba first and default (P1-58). */
const SOUND_STYLES = [
  { value: "kalimba", label: "Kalimba" },
  { value: "glass", label: "Glass" },
  { value: "retro", label: "Retro" },
] as const;

/** A small speaker: waves when sound is on, a cross when it is off. */
function SpeakerIcon({ on }: { on: boolean }) {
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

interface OptProps {
  label: string;
  checked: boolean;
  onChange: (on: boolean) => void;
}
function Opt({ label, checked, onChange }: OptProps) {
  return (
    <label className="hb-opt">
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
      />
      {label}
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
  return (
    <details className="hb-drawer hb-glass" open={p.open}>
      <summary className="hb-drawer-sum">
        Controls
        {sound ? (
          <button
            type="button"
            className="hb-btn hb-soundbtn"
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
        <button type="button" className="hb-btn" onClick={p.onReplay}>
          Replay
        </button>
        <button
          type="button"
          className="hb-btn"
          onClick={p.onSkip}
          disabled={p.canSkip === false}
        >
          Skip animation
        </button>
        {sound ? (
          <Opt
            label="Sound"
            checked={sound.on}
            onChange={(on) => sound.change?.(on)}
          />
        ) : null}
        {style ? (
          <label className="hb-opt">
            Sound style
            <select
              className="hb-btn"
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
        <Opt label="Fast mode" checked={p.fast} onChange={p.onFastChange} />
        <Opt
          label="Reduce effects"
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
