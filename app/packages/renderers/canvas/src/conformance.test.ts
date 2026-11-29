import { describe, expect, it } from "vitest";
import { checkLayerLit, runRendererConformance } from "../../conformance/src";
import { CanvasRenderer } from "./renderer";

runRendererConformance(
  "canvas",
  ({ clock }) => new CanvasRenderer({ raf: clock.raf, caf: clock.caf }),
);

describe("canvas: the per-layer hook (contract change 4)", () => {
  it("calls onLayerLit once per lit segment, in order, before onRouteLaid", async () => {
    expect(
      await checkLayerLit(
        ({ clock }) => new CanvasRenderer({ raf: clock.raf, caf: clock.caf }),
      ),
    ).toEqual([]);
  });
});
