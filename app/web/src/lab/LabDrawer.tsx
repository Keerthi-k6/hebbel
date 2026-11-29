import { TIER_IDS, TIERS } from "@hebbel/contracts";
import type { TierChoice } from "./fixtures";
import { type FrameStats, frameText } from "./frameStats";
import type { LabOptions, LabSnapshot, StageChoice } from "./labController";
import { MOODS } from "./labController";

export interface LabDrawerProps {
  open: boolean;
  onToggle: () => void;
  snapshot: LabSnapshot;
  frame: FrameStats | null;
  tunnelKind: string | null;
  onChange: (patch: Partial<LabOptions>) => void;
  onPlay: () => void;
  onSkip: () => void;
  onReset: () => void;
  onSheet: (on: boolean) => void;
}

const STAGES: readonly StageChoice[] = ["model", 0, 1, 2, 3, 4];

function stageLabel(s: StageChoice): string {
  return s === "model" ? "Follows model size" : `Stage ${s}`;
}

function parseStage(v: string): StageChoice {
  if (v === "model") return "model";
  const n = Number(v);
  return n === 0 || n === 1 || n === 2 || n === 3 || n === 4 ? n : "model";
}

/** The lab's own controls. Plain labels, 44 pixel targets (see lab.css). */
export function LabDrawer(p: LabDrawerProps) {
  const { options: o, playing, position, log, sheetOn, error } = p.snapshot;
  return (
    <aside className="lab-drawer" aria-label="Lab controls">
      <button
        type="button"
        className="lab-toggle"
        aria-expanded={p.open}
        aria-controls="lab-panel"
        onClick={p.onToggle}
      >
        {p.open ? "Hide lab" : "Lab"}
      </button>
      {p.open ? (
        <div id="lab-panel" className="lab-panel">
          <p className="lab-note">
            Dev only. Fixtures, no API, no answers. Next up: prompt {position}{" "}
            of 7.
          </p>
          <div className="lab-row">
            <button
              type="button"
              className="lab-btn lab-primary"
              disabled={playing}
              onClick={p.onPlay}
            >
              Play batch
            </button>
            <button
              type="button"
              className="lab-btn"
              disabled={!playing}
              onClick={p.onSkip}
            >
              Skip
            </button>
            <button type="button" className="lab-btn" onClick={p.onReset}>
              Reset day
            </button>
          </div>
          <label className="lab-field">
            Tier
            <select
              value={o.tier}
              disabled={o.deadEnd}
              onChange={(e) =>
                p.onChange({ tier: e.target.value as TierChoice })
              }
            >
              <option value="scripted">Scripted</option>
              {TIER_IDS.map((t) => (
                <option key={t} value={t}>
                  {TIERS[t].name}
                </option>
              ))}
            </select>
          </label>
          <label className="lab-check">
            <input
              type="checkbox"
              checked={o.deadEnd}
              onChange={(e) => p.onChange({ deadEnd: e.target.checked })}
            />
            Dead end (plays as a hallucination)
          </label>
          <label className="lab-field">
            Camera
            <select
              value={o.camera}
              onChange={(e) =>
                p.onChange({
                  camera: e.target.value === "chase" ? "chase" : "first-person",
                })
              }
            >
              <option value="first-person">First person</option>
              <option value="chase">Chase</option>
            </select>
          </label>
          <label className="lab-field">
            World stage
            <select
              value={String(o.stage)}
              onChange={(e) =>
                p.onChange({ stage: parseStage(e.target.value) })
              }
            >
              {STAGES.map((s) => (
                <option key={s} value={String(s)}>
                  {stageLabel(s)}
                </option>
              ))}
            </select>
          </label>
          <label className="lab-field">
            Mascot expression
            <select
              value={o.mood}
              onChange={(e) =>
                p.onChange({
                  mood: MOODS.find((m) => m === e.target.value) ?? "auto",
                })
              }
            >
              <option value="auto">Automatic</option>
              {MOODS.map((m) => (
                <option key={m} value={m}>
                  {m.charAt(0).toUpperCase() + m.slice(1)}
                </option>
              ))}
            </select>
          </label>
          <label className="lab-check">
            <input
              type="checkbox"
              checked={sheetOn}
              onChange={(e) => p.onSheet(e.target.checked)}
            />
            Show every expression on one sheet
          </label>
          <label className="lab-check">
            <input
              type="checkbox"
              checked={o.fast}
              onChange={(e) => p.onChange({ fast: e.target.checked })}
            />
            Fast mode
          </label>
          <label className="lab-check">
            <input
              type="checkbox"
              checked={o.reduceEffects}
              onChange={(e) => p.onChange({ reduceEffects: e.target.checked })}
            />
            Reduce effects
          </label>
          <p className="lab-note" role="status">
            {frameText(p.frame)} Tunnel: {p.tunnelKind ?? "not mounted"}.
          </p>
          {error ? (
            <p className="lab-error" role="alert">
              {error}
            </p>
          ) : null}
          <h2 className="lab-h">Hooks, in the order they fire</h2>
          {log.length === 0 ? (
            <p className="lab-note">None yet.</p>
          ) : (
            <ol className="lab-log">
              {log.map((l) => (
                <li key={l.n}>
                  {l.ms} ms: {l.text}
                </li>
              ))}
            </ol>
          )}
        </div>
      ) : null}
    </aside>
  );
}
