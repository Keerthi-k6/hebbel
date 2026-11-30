import { describe, expect, it } from "vitest";
import {
  checkLayerLit,
  checkTraceHooks,
  runRendererConformance,
} from "../../conformance/src";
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

describe("canvas: the trace hooks (contract change 5)", () => {
  it("calls the connect-back hooks in order, with the fizzle only for a dead end", async () => {
    expect(
      await checkTraceHooks(
        ({ clock }) => new CanvasRenderer({ raf: clock.raf, caf: clock.caf }),
      ),
    ).toEqual([]);
  });
});
