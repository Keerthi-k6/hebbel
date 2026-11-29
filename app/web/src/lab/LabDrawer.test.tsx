import { TIER_IDS, TIERS } from "@hebbel/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { LabDrawer, type LabDrawerProps } from "./LabDrawer";
import { DEFAULT_OPTIONS, type LabSnapshot } from "./labController";

const snapshot: LabSnapshot = {
  options: DEFAULT_OPTIONS,
  position: 3,
  playing: false,
  log: [{ n: 1, ms: 12, text: "onRouteLaid" }],
  last: null,
  sheetOn: false,
  error: null,
};
const noop = () => {};
const props: LabDrawerProps = {
  open: true,
  onToggle: noop,
  snapshot,
  frame: { p50: 16.7, p95: 20, p99: 30, frames: 100 },
  tunnelKind: "webgl",
  onChange: noop,
  onPlay: noop,
  onSkip: noop,
  onReset: noop,
  onSheet: noop,
};
const html = (p: Partial<LabDrawerProps> = {}) =>
  renderToStaticMarkup(<LabDrawer {...props} {...p} />);

describe("LabDrawer", () => {
  it("holds every control the task asks for", () => {
    const h = html();
    for (const text of [
      "Play batch",
      "Skip",
      "Tier",
      "Scripted",
      "Dead end",
      "Camera",
      "First person",
      "Chase",
      "World stage",
      "Follows model size",
      "Stage 0",
      "Stage 4",
      "Mascot expression",
      "Fast mode",
      "Reduce effects",
      "p50 16.7 ms",
      "p95 20.0 ms",
      "p99 30.0 ms",
      "Tunnel: webgl",
      "onRouteLaid",
    ]) {
      expect(h).toContain(text);
    }
  });

  it("lists all six tiers and all ten expressions", () => {
    const h = html();
    for (const id of TIER_IDS) {
      expect(h).toContain(`>${TIERS[id].name}<`);
    }
    for (const m of [
      "awake",
      "meh",
      "sad",
      "sleep",
      "happy",
      "listen",
      "think",
      "smug",
      "dizzy",
      "dim",
    ]) {
      expect(h).toContain(`>${m.charAt(0).toUpperCase() + m.slice(1)}<`);
    }
  });

  it("hides the panel when closed and shows an error and empty log", () => {
    expect(html({ open: false })).not.toContain("Play batch");
    const h = html({
      snapshot: { ...snapshot, log: [], error: "playBatch failed: x" },
      frame: null,
      tunnelKind: null,
    });
    expect(h).toContain("None yet.");
    expect(h).toContain("playBatch failed: x");
    expect(h).toContain("no data");
    expect(h).toContain("not mounted");
  });

  it("disables the tier choice for a dead end and Skip when idle", () => {
    const h = html({
      snapshot: { ...snapshot, options: { ...DEFAULT_OPTIONS, deadEnd: true } },
    });
    expect(h).toMatch(/<select[^>]*disabled/);
    expect(h).toMatch(/<button[^>]*disabled[^>]*>Skip/);
  });
});
