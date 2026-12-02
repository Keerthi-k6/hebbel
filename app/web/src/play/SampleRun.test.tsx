import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  SAMPLE_BACK_LABEL,
  SAMPLE_LEDE,
  SAMPLE_SKIP_LABEL,
  SAMPLE_WATCH_LABEL,
  SampleRun,
  sampleSceneOptions,
} from "./SampleRun";

const html = (props: Partial<Parameters<typeof SampleRun>[0]> = {}) =>
  renderToStaticMarkup(<SampleRun onClose={() => {}} {...props} />);

describe("the fly-through screen copy (pinned to the brief's Sample run row)", () => {
  it("carries the brief's three strings exactly", () => {
    expect(SAMPLE_WATCH_LABEL).toBe("Watch the fly-through");
    expect(SAMPLE_LEDE).toBe("See how a quiet board learns to light up.");
    expect(SAMPLE_BACK_LABEL).toBe("Back to title");
    const h = html();
    expect(h).toContain(SAMPLE_LEDE);
    expect(h).toContain(`aria-label="${SAMPLE_WATCH_LABEL}"`);
    expect(h).toContain(`>${SAMPLE_BACK_LABEL}</button>`);
  });

  it("a drifted line changes the markup (failure path)", () => {
    expect(html()).not.toContain("See how a quiet board learns to blink.");
  });

  it("offers Skip animation, the brief's Flight label, and no score entry", () => {
    const h = html();
    expect(h).toContain(`>${SAMPLE_SKIP_LABEL}</button>`);
    // The fly-through is a film: nothing here begins a run or asks the server.
    expect(h).not.toContain("Begin training");
    expect(h).not.toContain("Send");
  });
});

describe("reduce effects", () => {
  it("drops the scene to low quality and reduced motion", () => {
    expect(sampleSceneOptions(true)).toEqual({
      quality: "low",
      reducedMotion: true,
      debug: false,
    });
    expect(sampleSceneOptions(false)).toEqual({
      quality: "high",
      reducedMotion: false,
      debug: false,
    });
  });
});
