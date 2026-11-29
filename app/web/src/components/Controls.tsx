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
  return (
    <details className="hb-drawer hb-glass" open={p.open}>
      <summary className="hb-drawer-sum">Controls</summary>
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
